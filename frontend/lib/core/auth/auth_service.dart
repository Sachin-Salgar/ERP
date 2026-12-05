import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'authz_service.dart';
import '../network/api_client.dart';
import '../network/api_configuration.dart';

abstract class SecureStorageLike {
  Future<String?> read({required String key});
  Future<void> write({required String key, required String value});
  Future<void> delete({required String key});
}

class FlutterSecureStorageAdapter implements SecureStorageLike {
  final FlutterSecureStorage _inner = FlutterSecureStorage();
  @override
  Future<String?> read({required String key}) => _inner.read(key: key);
  @override
  Future<void> write({required String key, required String value}) =>
      _inner.write(key: key, value: value);
  @override
  Future<void> delete({required String key}) => _inner.delete(key: key);
}

class SecureSessionStorageException implements Exception {
  final List<String> failedOperations;

  SecureSessionStorageException(Iterable<String> operations)
    : failedOperations = List.unmodifiable(operations.toSet());

  @override
  String toString() =>
      'Secure session storage could not be verified: '
      '${failedOperations.join(', ')}.';
}

class PendingLoginContext {
  final String type;
  final String contextRef;
  final String label;

  const PendingLoginContext({
    required this.type,
    required this.contextRef,
    required this.label,
  });
}

class AuthService extends ChangeNotifier {
  static const String _sessionOriginKey = 'session_api_origin';
  static const String _sessionStateKey = 'session_state';
  static const String _sessionInvalidationKey = 'session_invalidation';
  static const String _validSessionState = 'valid';
  static const String _pendingSessionState = 'pending';
  static const String _invalidSessionState = 'invalid';
  static const List<String> _persistedSessionKeys = [
    'access_token',
    'refresh_token',
    'expires_at',
    'tenant_id',
    'context_type',
    'branch_id',
    _sessionOriginKey,
  ];

  final AuthZService authzService;
  final SecureStorageLike _secureStorage;
  final ApiClient Function(String baseUrl) _apiClientFactory;
  final Duration _storageOperationTimeout;
  late ApiClient _apiClient;
  AuthService({
    SecureStorageLike? secureStorage,
    ApiClient Function(String baseUrl)? apiClientFactory,
    AuthZService? authzService,
    Duration storageOperationTimeout = const Duration(seconds: 5),
  }) : _secureStorage = secureStorage ?? FlutterSecureStorageAdapter(),
       _apiClientFactory =
           apiClientFactory ?? ((baseUrl) => ApiClient(baseUrl: baseUrl)),
       _storageOperationTimeout = storageOperationTimeout,
       authzService = authzService ?? AuthZService();

  String? _accessToken, _refreshToken;
  String? _sessionOrigin;
  String? _pendingSelectionOrigin;
  String? _currentBaseUrl;
  DateTime? _expiresAt;
  Future<bool>? _refreshRequest;
  bool _initialized = false;
  bool _isLoggingOut = false;
  bool _sessionRestoreInProgress = false;
  int _sessionGeneration = 0;
  int _authOperationGeneration = 0;
  String? currentTenantId, currentBranchId;
  Map<String, dynamic>? currentUser, deploymentInfo;
  String? contextType;
  String? _postAuthRoute;
  String? _pendingSelectionToken;
  List<PendingLoginContext> _pendingContexts = const [];
  Future<bool>? _selectionRequest;
  List<Map<String, dynamic>> availableModules = const [];
  bool _accessibleModulesLoaded = false;
  String? lastLoginError;
  final Set<Future<bool>> _sessionWrites = {};
  int _sessionInvalidationCount = 0;
  bool _storageTrusted = true;
  Future<void> _sessionPersistenceTail = Future<void>.value();
  final Set<Future<void>> _lateStorageWrites = {};
  bool get isAuthenticated =>
      _accessToken != null &&
      _expiresAt != null &&
      DateTime.now().isBefore(_expiresAt!);
  String? get accessToken => _accessToken;
  bool get hasPendingSelection =>
      !isAuthenticated &&
      _pendingSelectionToken != null &&
      _pendingContexts.isNotEmpty;
  List<PendingLoginContext> get pendingContexts => _pendingContexts;
  String get nextPostAuthRoute => !isAuthenticated
      ? '/login'
      : _postAuthRoute ??
            (contextType == 'platform' ? '/platform' : '/dashboard');
  Future<void> ensureEffectivePermissionsLoaded({String? baseUrl}) async {
    if (!isAuthenticated || currentUser == null || currentUser!['id'] == null)
      return;
    final userId = currentUser!['id'].toString();
    final targetBaseUrl =
        baseUrl ?? _currentBaseUrl ?? ApiConfiguration.baseUrl;
    _ensureApiClient(targetBaseUrl);
    if (authzService.isLoaded && authzService.loadedForUserId == userId) {
      return;
    }
    if (authzService.isLoading && authzService.loadedForUserId == userId) {
      return;
    }
    await authzService.loadPermissions(_apiClient, userId);
  }

  void _ensureApiClient(String baseUrl) {
    final normalizedBaseUrl = ApiConfiguration.normalizeBaseUrl(baseUrl);
    _apiClient = _apiClientFactory(normalizedBaseUrl);
  }

  Future<void> init(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    if (_initialized) {
      await prepareForApiOrigin(origin);
      return;
    }

    final generation = ++_authOperationGeneration;
    _sessionRestoreInProgress = true;
    _currentBaseUrl = origin;
    try {
      final invalidationState = await _readSecureValue(_sessionInvalidationKey);
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      if (invalidationState != null) {
        await _clearPersistedSession();
        if (!_isAuthOperationEpochCurrent(generation, origin)) return;
        _initialized = true;
        return;
      }

      final storedState = await _readSecureValue(_sessionStateKey);
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      if (storedState != _validSessionState) {
        await _clearPersistedSession();
        if (!_isAuthOperationEpochCurrent(generation, origin)) return;
        _initialized = true;
        return;
      }

      final storedOrigin = await _readSecureValue(_sessionOriginKey);
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final normalizedStoredOrigin = _normalizeStoredOrigin(storedOrigin);
      if (normalizedStoredOrigin != origin) {
        await _invalidateSessionForOriginChange(origin);
        return;
      }

      final accessToken = await _readSecureValue('access_token');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final refreshToken = await _readSecureValue('refresh_token');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final expiresAt = await _readSecureValue('expires_at');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final tenantId = await _readSecureValue('tenant_id');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final storedContextType = await _readSecureValue('context_type');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final branchId = await _readSecureValue('branch_id');
      if (!_isAuthOperationEpochCurrent(generation, origin)) return;
      final parsedExpiry = DateTime.tryParse(expiresAt ?? '');
      if (accessToken == null || refreshToken == null || parsedExpiry == null) {
        await _clearPersistedSession();
        if (!_isAuthOperationEpochCurrent(generation, origin)) return;
        _initialized = true;
        return;
      }

      _sessionOrigin = origin;
      _accessToken = accessToken;
      _refreshToken = refreshToken;
      _expiresAt = parsedExpiry;
      currentTenantId = tenantId;
      contextType = storedContextType;
      currentBranchId = branchId;
      _initialized = true;
      if (_accessToken != null) notifyListeners();
    } on SecureSessionStorageException {
      if (_isAuthOperationEpochCurrent(generation, origin)) rethrow;
    } finally {
      if (generation == _authOperationGeneration) {
        _sessionRestoreInProgress = false;
      }
    }
  }

  Future<String?> _readSecureValue(String key) async {
    try {
      return await _secureStorage
          .read(key: key)
          .timeout(_storageOperationTimeout);
    } on TimeoutException {
      _storageTrusted = false;
      throw SecureSessionStorageException(['read:$key']);
    } catch (_) {
      _storageTrusted = false;
      throw SecureSessionStorageException(['read:$key']);
    }
  }

  Future<void> _writeSecureValue(String key, String value) async {
    Future<void>? operation;
    try {
      operation = _secureStorage.write(key: key, value: value);
      await operation.timeout(_storageOperationTimeout);
    } on TimeoutException {
      _storageTrusted = false;
      if (operation != null) _observeLateStorageWrite(operation);
      throw SecureSessionStorageException(['write:$key']);
    } catch (_) {
      _storageTrusted = false;
      throw SecureSessionStorageException(['write:$key']);
    }
  }

  Future<void> _deleteSecureValue(String key) async {
    try {
      await _secureStorage.delete(key: key).timeout(_storageOperationTimeout);
    } on TimeoutException {
      _storageTrusted = false;
      throw SecureSessionStorageException(['delete:$key']);
    } catch (_) {
      _storageTrusted = false;
      throw SecureSessionStorageException(['delete:$key']);
    }
  }

  void _observeLateStorageWrite(Future<void> operation) {
    _lateStorageWrites.add(operation);
    unawaited(
      operation.then<void>(
        (_) async {
          _lateStorageWrites.remove(operation);
          _authOperationGeneration++;
          _clearLocalSession();
          _clearPendingSelection();
          try {
            await _clearPersistedSession();
            _storageTrusted = _lateStorageWrites.isEmpty;
            if (_storageTrusted) lastLoginError = null;
          } on SecureSessionStorageException {
            _storageTrusted = false;
            lastLoginError =
                'Secure session storage could not be verified. '
                'Restart the application before signing in again.';
            notifyListeners();
          }
        },
        onError: (Object _) {
          _lateStorageWrites.remove(operation);
          _storageTrusted = false;
          lastLoginError =
              'Secure session storage could not be verified. '
              'Restart the application before signing in again.';
          notifyListeners();
        },
      ),
    );
  }

  Future<T> _withSessionPersistence<T>(Future<T> Function() operation) async {
    final previous = _sessionPersistenceTail;
    final release = Completer<void>();
    _sessionPersistenceTail = release.future;
    try {
      await previous.timeout(_storageOperationTimeout);
      return await operation();
    } on TimeoutException {
      _storageTrusted = false;
      throw SecureSessionStorageException(['pending session storage']);
    } finally {
      release.complete();
    }
  }

  String? _normalizeStoredOrigin(String? origin) {
    if (origin == null) return null;
    try {
      return ApiConfiguration.normalizeBaseUrl(origin, requireHttps: false);
    } on ApiConfigurationException {
      return null;
    }
  }

  Future<void> prepareForApiOrigin(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    _ensureStorageTrusted();
    final previousOrigin = _currentBaseUrl;
    if (previousOrigin != null && previousOrigin != origin) {
      _authOperationGeneration++;
    }
    _currentBaseUrl = origin;

    if (!_initialized &&
        (_accessToken != null ||
            _refreshToken != null ||
            _sessionOrigin != null)) {
      await init(origin);
      return;
    }

    final hasSessionState =
        _sessionRestoreInProgress ||
        _sessionOrigin != null ||
        _sessionWrites.isNotEmpty ||
        _accessToken != null ||
        _refreshToken != null ||
        currentTenantId != null ||
        currentBranchId != null ||
        contextType != null ||
        currentUser != null;
    if (hasSessionState && _sessionOrigin != origin) {
      await _invalidateSessionForOriginChange(origin);
    }

    if (_pendingSelectionToken != null && _pendingSelectionOrigin != origin) {
      _clearPendingSelection();
      notifyListeners();
    }
  }

  Future<void> _invalidateSessionForOriginChange(String origin) async {
    final pendingRefresh = _refreshRequest;
    final pendingSessionWrites = _sessionWrites.toList();
    final pendingOperations = <Future<void>>[
      if (pendingRefresh != null) pendingRefresh.then<void>((_) {}),
      ...pendingSessionWrites.map((write) => write.then<void>((_) {})),
    ];
    final failures = <String>[];
    _authOperationGeneration++;
    _sessionInvalidationCount++;
    _sessionRestoreInProgress = false;
    _clearLocalSession();
    _clearPendingSelection();

    try {
      try {
        await _withSessionPersistence(
          () =>
              _writeSecureValue(_sessionInvalidationKey, _invalidSessionState),
        );
      } catch (error) {
        failures.addAll(
          _storageFailureOperations(error, 'write:$_sessionInvalidationKey'),
        );
      }

      try {
        await _awaitPendingOperations(pendingOperations);
      } catch (error) {
        failures.addAll(
          _storageFailureOperations(error, 'pending session operation'),
        );
      }

      try {
        await _clearPersistedSession();
      } catch (error) {
        failures.addAll(
          _storageFailureOperations(error, 'clear persisted session'),
        );
      }
    } finally {
      _initialized = true;
      _currentBaseUrl = origin;
      _sessionInvalidationCount--;
      notifyListeners();
    }

    if (failures.isNotEmpty) {
      _storageTrusted = false;
      throw SecureSessionStorageException(failures);
    }
    _storageTrusted = _lateStorageWrites.isEmpty;
  }

  Future<void> _awaitPendingOperations(List<Future<void>> operations) async {
    if (operations.isEmpty) return;
    try {
      await Future.wait(operations).timeout(_storageOperationTimeout);
    } on TimeoutException {
      _storageTrusted = false;
      throw SecureSessionStorageException(['pending session operation']);
    } catch (error) {
      _storageTrusted = false;
      throw SecureSessionStorageException(
        _storageFailureOperations(error, 'pending session operation'),
      );
    }
  }

  Future<void> _clearPersistedSession() async {
    await _withSessionPersistence(_clearPersistedSessionUnlocked);
  }

  Future<void> _clearPersistedSessionUnlocked() async {
    final failures = <String>[];
    try {
      await _writeSecureValue(_sessionInvalidationKey, _invalidSessionState);
    } catch (error) {
      failures.addAll(
        _storageFailureOperations(error, 'write:$_sessionInvalidationKey'),
      );
    }
    try {
      await _writeSecureValue(_sessionStateKey, _invalidSessionState);
    } catch (error) {
      failures.addAll(_storageFailureOperations(error, 'write:session_state'));
    }

    for (final key in _persistedSessionKeys) {
      try {
        await _deleteSecureValue(key);
      } catch (error) {
        failures.addAll(_storageFailureOperations(error, 'delete:$key'));
      }
    }

    if (_lateStorageWrites.isNotEmpty) {
      failures.add('pending late storage write');
    }

    try {
      await _deleteSecureValue(_sessionStateKey);
    } catch (error) {
      failures.addAll(
        _storageFailureOperations(error, 'delete:$_sessionStateKey'),
      );
    }

    if (failures.isEmpty) {
      try {
        await _deleteSecureValue(_sessionInvalidationKey);
      } catch (error) {
        failures.addAll(
          _storageFailureOperations(error, 'delete:$_sessionInvalidationKey'),
        );
      }
    }

    if (failures.isNotEmpty) {
      _storageTrusted = false;
      throw SecureSessionStorageException(failures);
    }
    _storageTrusted = _lateStorageWrites.isEmpty;
  }

  List<String> _storageFailureOperations(Object error, String fallback) =>
      error is SecureSessionStorageException
      ? error.failedOperations
      : [fallback];

  void _ensureStorageTrusted() {
    if (!_storageTrusted) {
      throw SecureSessionStorageException([
        'session storage state is untrusted',
      ]);
    }
  }

  Future<Map<String, dynamic>?> bootstrap(String baseUrl) async {
    _ensureApiClient(baseUrl);
    try {
      final r = await _apiClient.get('/api/v1/bootstrap');
      if (r.statusCode != 200) return null;
      final b = jsonDecode(r.body) as Map<String, dynamic>;
      deploymentInfo = (b['deployment'] as Map<String, dynamic>?) ?? {};
      notifyListeners();
      return b;
    } catch (_) {
      return null;
    }
  }

  Future<bool> login(String baseUrl, String identifier, String password) async {
    if (_isLoggingOut) return false;
    if (!_storageTrusted) {
      lastLoginError =
          'Secure session storage could not be verified. '
          'Restart the application before signing in again.';
      notifyListeners();
      return false;
    }
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    try {
      await prepareForApiOrigin(origin);
    } on SecureSessionStorageException {
      lastLoginError =
          'Secure session storage could not be verified. '
          'Restart the application before signing in again.';
      notifyListeners();
      return false;
    }
    if (_isLoggingOut || !_storageTrusted || _currentBaseUrl != origin) {
      return false;
    }
    final operationGeneration = ++_authOperationGeneration;
    _ensureApiClient(origin);
    lastLoginError = null;
    try {
      final r = await _apiClient.post(
        '/api/v1/auth/login',
        body: {'identifier': identifier, 'password': password},
      );
      if (!_isAuthOperationCurrent(operationGeneration, origin)) {
        return false;
      }
      if (r.statusCode != 200) {
        lastLoginError = _loginErrorFromResponse(r.statusCode, r.body);
        if (kDebugMode)
          debugPrint(
            'ERP login failed: HTTP ${r.statusCode}; ${lastLoginError ?? 'no response message'}',
          );
        return false;
      }
      final body = jsonDecode(r.body) as Map<String, dynamic>;
      if (body['resolution'] == 'SELECT') {
        final token = body['pendingSelectionToken'];
        final contexts = body['contexts'];
        if (token is! String || token.isEmpty || contexts is! List) {
          lastLoginError = 'Login could not be completed. Please try again.';
          return false;
        }
        final safeContexts = contexts
            .whereType<Map>()
            .map((context) {
              final type = context['type'];
              final contextRef = context['contextRef'];
              final label = context['label'];
              if (type is! String ||
                  contextRef is! String ||
                  label is! String ||
                  type.isEmpty ||
                  contextRef.isEmpty ||
                  label.trim().isEmpty) {
                return null;
              }
              return PendingLoginContext(
                type: type,
                contextRef: contextRef,
                label: label.trim(),
              );
            })
            .whereType<PendingLoginContext>()
            .toList(growable: false);
        if (safeContexts.isEmpty) {
          lastLoginError = 'Login could not be completed. Please try again.';
          return false;
        }
        _clearLocalSession();
        _clearPendingSelection();
        await _clearPersistedSession();
        if (!_isAuthOperationCurrent(operationGeneration, origin)) {
          return false;
        }
        _pendingSelectionToken = token;
        _pendingContexts = safeContexts;
        _pendingSelectionOrigin = origin;
        lastLoginError = null;
        notifyListeners();
        return false;
      }
      if (!await _storeSession(body, origin, operationGeneration)) {
        if (!_isAuthOperationEpochCurrent(operationGeneration, origin)) {
          return false;
        }
        lastLoginError = 'Login could not be completed. Please try again.';
        return false;
      }
      if (contextType == 'tenant') {
        await loadAccessibleModules(origin);
        await fetchEffectivePermissions(origin);
      }
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      notifyListeners();
      return true;
    } on SecureSessionStorageException {
      if (!_isAuthOperationEpochCurrent(operationGeneration, origin)) {
        return false;
      }
      lastLoginError =
          'Secure session storage could not be verified. '
          'Restart the application before signing in again.';
      notifyListeners();
      return false;
    } on TimeoutException {
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      lastLoginError = 'Unable to reach the ERP server (request timed out).';
      if (kDebugMode) debugPrint('ERP login failed: request timed out.');
      return false;
    } catch (e) {
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      lastLoginError = 'Unable to reach the ERP server. Check the API connection and try again.';
      if (kDebugMode) debugPrint('ERP login failed: $e');
      return false;
    }
  }

  Future<bool> selectContext(String baseUrl, String contextRef) async {
    if (_selectionRequest != null) return false;
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    await prepareForApiOrigin(origin);
    if (_isLoggingOut ||
        !hasPendingSelection ||
        _pendingSelectionOrigin != origin ||
        _selectionRequest != null) {
      return false;
    }
    final operationGeneration = ++_authOperationGeneration;
    final token = _pendingSelectionToken!;
    final request = _completeContextSelection(
      origin,
      token,
      contextRef,
      operationGeneration,
    );
    _selectionRequest = request;
    try {
      return await request;
    } finally {
      _selectionRequest = null;
    }
  }

  Future<bool> _completeContextSelection(
    String origin,
    String token,
    String contextRef,
    int operationGeneration,
  ) async {
    _ensureApiClient(origin);
    try {
      final response = await _apiClient.post(
        '/api/v1/auth/select-context',
        body: {'pendingSelectionToken': token, 'contextRef': contextRef},
      );
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      if (response.statusCode != 200) {
        _clearPendingSelection();
        lastLoginError =
            'This login choice is no longer available. Please sign in again.';
        notifyListeners();
        return false;
      }
      final body = jsonDecode(response.body) as Map<String, dynamic>;
      if (!await _storeSession(body, origin, operationGeneration)) {
        if (!_isAuthOperationEpochCurrent(operationGeneration, origin)) {
          return false;
        }
        _clearPendingSelection();
        lastLoginError =
            'This login choice is no longer available. Please sign in again.';
        notifyListeners();
        return false;
      }
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      _clearPendingSelection();
      await loadAccessibleModules(origin);
      await fetchEffectivePermissions(origin);
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      lastLoginError = null;
      notifyListeners();
      return true;
    } on SecureSessionStorageException {
      if (!_isAuthOperationEpochCurrent(operationGeneration, origin)) {
        return false;
      }
      lastLoginError =
          'Secure session storage could not be verified. '
          'Restart the application before signing in again.';
      notifyListeners();
      return false;
    } on TimeoutException {
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      lastLoginError = 'The selection request timed out. Please try again.';
      notifyListeners();
      return false;
    } catch (_) {
      if (!_isAuthOperationCurrent(operationGeneration, origin)) return false;
      lastLoginError = 'Unable to complete the selection. Please try again or sign in again.';
      notifyListeners();
      return false;
    }
  }

  void cancelPendingSelection() {
    _authOperationGeneration++;
    _clearPendingSelection();
    lastLoginError = null;
    notifyListeners();
  }

  void _clearPendingSelection() {
    _pendingSelectionToken = null;
    _pendingContexts = const [];
    _pendingSelectionOrigin = null;
  }

  bool _isAuthOperationCurrent(int generation, String origin) =>
      _isAuthOperationEpochCurrent(generation, origin) && _storageTrusted;

  bool _isAuthOperationEpochCurrent(int generation, String origin) =>
      generation == _authOperationGeneration &&
      _currentBaseUrl == origin &&
      !_isLoggingOut &&
      _sessionInvalidationCount == 0;

  void _clearLocalSession() {
    _sessionGeneration++;
    _refreshRequest = null;
    _accessToken = null;
    _refreshToken = null;
    _sessionOrigin = null;
    _expiresAt = null;
    currentTenantId = null;
    currentBranchId = null;
    currentUser = null;
    contextType = null;
    _postAuthRoute = null;
    availableModules = const [];
    _accessibleModulesLoaded = false;
    authzService.clear();
  }

  String _loginErrorFromResponse(int statusCode, String body) {
    String? message;
    try {
      final decoded = jsonDecode(body);
      if (decoded is Map<String, dynamic>) {
        final value = decoded['message'] ?? decoded['error'];
        if (value is String && value.trim().isNotEmpty) message = value.trim();
      }
    } catch (_) {}
    if (statusCode == 401) return 'Incorrect username or password.';
    if (statusCode == 400 || statusCode == 422)
      return message ?? 'The login request was rejected by the ERP server.';
    if (statusCode >= 500)
      return 'ERP server error (HTTP $statusCode). Please try again later.';
    return message ?? 'Login failed (HTTP $statusCode).';
  }

  Future<bool> _storeSession(
    Map<String, dynamic> body,
    String origin,
    int authOperationGeneration,
  ) async {
    final accessToken = body['accessToken'];
    final refreshToken = body['refreshToken'];
    if (accessToken is! String ||
        accessToken.isEmpty ||
        refreshToken is! String ||
        refreshToken.isEmpty) {
      return false;
    }
    final expiresAt = DateTime.tryParse(body['expiresAt']?.toString() ?? '');
    final sessionOrigin = ApiConfiguration.normalizeBaseUrl(origin);
    if (expiresAt == null ||
        !_isAuthOperationCurrent(authOperationGeneration, sessionOrigin)) {
      return false;
    }

    _sessionGeneration++;
    _refreshRequest = null;
    final generation = _sessionGeneration;
    final nextContextType = body['contextType']?.toString() ?? 'tenant';
    final nextPostAuthRoute = _safeDestination(
      body['destination']?.toString(),
      nextContextType,
    );
    final nextUser = body['user'] as Map<String, dynamic>?;
    final s = (body['session'] as Map<String, dynamic>?) ?? {};
    final tenant = (s['tenantId'] ?? nextUser?['tenantId'] ?? '')
        .toString()
        .trim();
    final nextTenantId = tenant.isEmpty ? null : tenant;
    final branch = (s['branchId'] ?? '').toString().trim();
    final nextBranchId = branch.isEmpty ? null : branch;
    final write = _withSessionPersistence(
      () => _persistSession(
        generation: generation,
        authOperationGeneration: authOperationGeneration,
        origin: sessionOrigin,
        accessToken: accessToken,
        refreshToken: refreshToken,
        expiresAt: expiresAt,
        tenantId: nextTenantId,
        contextType: nextContextType,
        branchId: nextBranchId,
      ),
    );
    _sessionWrites.add(write);
    try {
      if (!await write ||
          !_isSessionWriteCurrent(
            generation,
            authOperationGeneration,
            sessionOrigin,
          )) {
        if (generation == _sessionGeneration) _clearLocalSession();
        return false;
      }
      _sessionOrigin = sessionOrigin;
      _accessToken = accessToken;
      _refreshToken = refreshToken;
      _expiresAt = expiresAt;
      currentTenantId = nextTenantId;
      currentBranchId = nextBranchId;
      contextType = nextContextType;
      _postAuthRoute = nextPostAuthRoute;
      currentUser = nextUser;
      _initialized = true;
      notifyListeners();
      return true;
    } on SecureSessionStorageException {
      if (generation == _sessionGeneration &&
          authOperationGeneration == _authOperationGeneration &&
          !_isLoggingOut) {
        _clearLocalSession();
        try {
          await _clearPersistedSession();
        } catch (cleanupError) {
          throw SecureSessionStorageException([
            'persist session',
            ..._storageFailureOperations(
              cleanupError,
              'clear persisted session',
            ),
          ]);
        }
      }
      rethrow;
    } finally {
      _sessionWrites.remove(write);
    }
  }

  Future<bool> _persistSession({
    required int generation,
    required int authOperationGeneration,
    required String origin,
    required String accessToken,
    required String refreshToken,
    required DateTime expiresAt,
    required String? tenantId,
    required String? contextType,
    required String? branchId,
  }) async {
    if (!_isSessionWriteCurrent(generation, authOperationGeneration, origin)) {
      return false;
    }
    await _writeSecureValue(_sessionStateKey, _pendingSessionState);
    if (!_isSessionWriteCurrent(generation, authOperationGeneration, origin)) {
      await _clearPersistedSessionUnlocked();
      return false;
    }

    Future<bool> writeOrAbort(Future<bool> Function() write) async {
      if (await write()) return true;
      await _clearPersistedSessionUnlocked();
      return false;
    }

    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => _writeSecureValue('access_token', accessToken),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => _writeSecureValue('refresh_token', refreshToken),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => _writeSecureValue('expires_at', expiresAt.toIso8601String()),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => tenantId == null
            ? _deleteSecureValue('tenant_id')
            : _writeSecureValue('tenant_id', tenantId),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => contextType == null
            ? _deleteSecureValue('context_type')
            : _writeSecureValue('context_type', contextType),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => branchId == null
            ? _deleteSecureValue('branch_id')
            : _writeSecureValue('branch_id', branchId),
      ),
    )) {
      return false;
    }
    if (!await writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => _writeSecureValue(_sessionOriginKey, origin),
      ),
    )) {
      return false;
    }
    return writeOrAbort(
      () => _writeSessionValue(
        generation,
        authOperationGeneration,
        origin,
        () => _writeSecureValue(_sessionStateKey, _validSessionState),
      ),
    );
  }

  Future<bool> _writeSessionValue(
    int generation,
    int authOperationGeneration,
    String origin,
    Future<void> Function() write,
  ) async {
    if (!_isSessionWriteCurrent(generation, authOperationGeneration, origin)) {
      return false;
    }
    await write();
    return _isSessionWriteCurrent(generation, authOperationGeneration, origin);
  }

  bool _isSessionWriteCurrent(
    int generation,
    int authOperationGeneration,
    String origin,
  ) =>
      generation == _sessionGeneration &&
      authOperationGeneration == _authOperationGeneration &&
      _currentBaseUrl == origin &&
      !_isLoggingOut &&
      _sessionInvalidationCount == 0 &&
      _storageTrusted;

  String _safeDestination(String? destination, String? type) {
    if (destination == '/platform' && type == 'platform') return destination!;
    if (destination == '/dashboard' && type == 'tenant') return destination!;
    return type == 'platform' ? '/platform' : '/dashboard';
  }

  Future<bool> loadMe(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    await prepareForApiOrigin(origin);
    if (_accessToken == null) return false;
    _ensureApiClient(origin);
    final generation = _sessionGeneration;
    try {
      final r = await _apiClient.get('/api/v1/auth/me');
      if (r.statusCode != 200) return false;
      final b = jsonDecode(r.body) as Map<String, dynamic>;
      if (generation != _sessionGeneration || _sessionOrigin != origin) {
        return false;
      }
      final nextUser = b['user'] as Map<String, dynamic>?;
      final nextTenantId = (nextUser?['tenantId'] ?? currentTenantId)
          ?.toString();
      final branch = nextUser?['branchId']?.toString();
      final nextBranchId = branch == null || branch.isEmpty ? null : branch;
      await _withSessionPersistence(() async {
        if (generation != _sessionGeneration || _sessionOrigin != origin) {
          return;
        }
        if (nextBranchId == null) {
          await _deleteSecureValue('branch_id');
        } else {
          await _writeSecureValue('branch_id', nextBranchId);
        }
      });
      if (generation != _sessionGeneration || _sessionOrigin != origin) {
        return false;
      }
      currentUser = nextUser;
      currentTenantId = nextTenantId;
      currentBranchId = nextBranchId;
      notifyListeners();
      return true;
    } on SecureSessionStorageException catch (storageError) {
      if (generation == _sessionGeneration) _clearLocalSession();
      try {
        await _clearPersistedSession();
      } on SecureSessionStorageException catch (cleanupError) {
        _storageTrusted = false;
        throw SecureSessionStorageException([
          ...storageError.failedOperations,
          ...cleanupError.failedOperations,
        ]);
      }
      rethrow;
    } catch (_) {
      return false;
    }
  }

  Future<bool> tryRefresh() async {
    if (_isLoggingOut) return false;
    final origin = _currentBaseUrl;
    if (origin == null) return false;
    await prepareForApiOrigin(origin);
    if (_isLoggingOut ||
        _sessionOrigin != origin ||
        _refreshToken == null ||
        _refreshToken!.isEmpty) {
      return false;
    }
    if (_refreshRequest != null) return _refreshRequest!;

    _ensureApiClient(origin);
    final generation = _sessionGeneration;
    final refreshToken = _refreshToken!;
    final request = _performRefresh(
      _apiClient,
      origin,
      generation,
      refreshToken,
    );
    _refreshRequest = request;
    try {
      return await request;
    } finally {
      if (identical(_refreshRequest, request)) _refreshRequest = null;
    }
  }

  Future<bool> _performRefresh(
    ApiClient apiClient,
    String origin,
    int generation,
    String refreshToken,
  ) async {
    try {
      if (!_isRefreshCurrent(generation, origin)) return false;
      final r = await apiClient.post(
        '/api/v1/auth/refresh',
        body: {'refreshToken': refreshToken},
      );
      if (!_isRefreshCurrent(generation, origin)) {
        return false;
      }
      if (r.statusCode != 200) return false;
      final b = jsonDecode(r.body) as Map<String, dynamic>;
      final nextAccessToken = b['accessToken'];
      if (nextAccessToken is! String || nextAccessToken.isEmpty) return false;
      final nextExpiresAt =
          DateTime.tryParse(b['expiresAt']?.toString() ?? '') ?? _expiresAt;
      if (nextExpiresAt == null) return false;
      final rotatedRefreshToken = b['refreshToken'];
      final nextRefreshToken =
          rotatedRefreshToken is String && rotatedRefreshToken.isNotEmpty
          ? rotatedRefreshToken
          : refreshToken;
      final persisted = await _withSessionPersistence(() async {
        if (!_isRefreshCurrent(generation, origin)) return false;
        await _writeSecureValue(_sessionStateKey, _pendingSessionState);
        if (!_isRefreshCurrent(generation, origin)) return false;
        await _writeSecureValue('access_token', nextAccessToken);
        if (!_isRefreshCurrent(generation, origin)) return false;
        await _writeSecureValue('refresh_token', nextRefreshToken);
        if (!_isRefreshCurrent(generation, origin)) return false;
        await _writeSecureValue('expires_at', nextExpiresAt.toIso8601String());
        if (!_isRefreshCurrent(generation, origin)) return false;
        await _writeSecureValue(_sessionStateKey, _validSessionState);
        return _isRefreshCurrent(generation, origin);
      });
      if (!persisted || !_isRefreshCurrent(generation, origin)) return false;
      _accessToken = nextAccessToken;
      _refreshToken = nextRefreshToken;
      _expiresAt = nextExpiresAt;
      notifyListeners();
      return true;
    } on SecureSessionStorageException catch (storageError) {
      if (generation == _sessionGeneration &&
          _sessionOrigin == origin &&
          _currentBaseUrl == origin &&
          !_isLoggingOut &&
          _sessionInvalidationCount == 0) {
        _clearLocalSession();
        try {
          await _clearPersistedSession();
        } on SecureSessionStorageException catch (cleanupError) {
          _storageTrusted = false;
          throw SecureSessionStorageException([
            ...storageError.failedOperations,
            ...cleanupError.failedOperations,
          ]);
        }
      }
      rethrow;
    } catch (_) {
      return false;
    }
  }

  bool _isRefreshCurrent(int generation, String origin) =>
      generation == _sessionGeneration &&
      _sessionOrigin == origin &&
      _currentBaseUrl == origin &&
      !_isLoggingOut &&
      _sessionInvalidationCount == 0 &&
      _storageTrusted;

  Future<bool> restoreSession(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    await prepareForApiOrigin(origin);
    _ensureApiClient(origin);
    if (_sessionOrigin != origin ||
        _accessToken == null ||
        _refreshToken == null) {
      return false;
    }
    final generation = _sessionGeneration;
    if (_expiresAt != null && DateTime.now().isAfter(_expiresAt!)) {
      if (!await tryRefresh()) {
        if (generation != _sessionGeneration) return false;
        await logout();
        return false;
      }
    }
    if (generation != _sessionGeneration || _sessionOrigin != origin) {
      return false;
    }
    if (!await loadMe(baseUrl)) {
      if (generation != _sessionGeneration || _sessionOrigin != origin) {
        return false;
      }
      if (!await tryRefresh() || !await loadMe(baseUrl)) {
        if (generation != _sessionGeneration || _sessionOrigin != origin) {
          return false;
        }
        await logout();
        return false;
      }
    }
    if (generation != _sessionGeneration || _sessionOrigin != origin) {
      return false;
    }
    if (contextType == 'tenant') {
      await loadAccessibleModules(baseUrl);
      await fetchEffectivePermissions(baseUrl);
    }
    return generation == _sessionGeneration && _sessionOrigin == origin;
  }

  Future<bool> loadAccessibleModules(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    await prepareForApiOrigin(origin);
    if (_accessToken == null) return false;
    final generation = _sessionGeneration;
    _ensureApiClient(origin);
    try {
      final r = await _apiClient.get('/api/v1/auth/modules');
      if (r.statusCode != 200 ||
          generation != _sessionGeneration ||
          _sessionOrigin != origin) {
        return false;
      }
      final b = jsonDecode(r.body) as Map<String, dynamic>;
      availableModules = ((b['modules'] as List<dynamic>?) ?? const [])
          .map((x) => Map<String, dynamic>.from(x as Map))
          .toList();
      _accessibleModulesLoaded = true;
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<List<String>> fetchEffectivePermissions(String baseUrl) async {
    final origin = ApiConfiguration.normalizeBaseUrl(baseUrl);
    await prepareForApiOrigin(origin);
    if (_accessToken == null || currentUser == null) return [];
    final generation = _sessionGeneration;
    _ensureApiClient(origin);
    final id = currentUser?['id'] as String?;
    if (id == null) return [];
    final result = await authzService.loadPermissions(_apiClient, id);
    if (generation != _sessionGeneration || _sessionOrigin != origin) {
      return [];
    }
    return result;
  }

  bool hasPermission(String key) => authzService.hasPermission(key);
  bool hasModule(String code) =>
      code.trim().isEmpty ||
      (_accessibleModulesLoaded &&
          availableModules.any(
            (m) => (m['code'] ?? '').toString() == code.trim(),
          ));
  Future<void> logout() async {
    if (_isLoggingOut) return;
    _isLoggingOut = true;
    _authOperationGeneration++;
    final pendingRefresh = _refreshRequest;
    final pendingSessionWrites = _sessionWrites.toList();
    _sessionGeneration++;
    _refreshRequest = null;
    _refreshToken = null;
    final storageFailures = <String>[];
    final invalidationMarker = _withSessionPersistence(
      () => _writeSecureValue(_sessionInvalidationKey, _invalidSessionState),
    );
    try {
      if (_accessToken != null) {
        _ensureApiClient(_currentBaseUrl ?? ApiConfiguration.baseUrl);
        await _apiClient.post('/api/v1/auth/logout');
      }
    } catch (_) {}
    try {
      await invalidationMarker;
    } catch (error) {
      storageFailures.addAll(
        _storageFailureOperations(error, 'write:$_sessionInvalidationKey'),
      );
    }

    try {
      final pendingOperations = <Future<void>>[
        if (pendingRefresh != null) pendingRefresh.then<void>((_) {}),
        ...pendingSessionWrites.map((write) => write.then<void>((_) {})),
      ];
      try {
        await _awaitPendingOperations(pendingOperations);
      } catch (error) {
        storageFailures.addAll(
          _storageFailureOperations(error, 'pending logout operation'),
        );
      }
    } finally {
      try {
        _clearLocalSession();
        _clearPendingSelection();
        await _clearPersistedSession();
        notifyListeners();
      } catch (error) {
        storageFailures.addAll(
          _storageFailureOperations(error, 'clear persisted session'),
        );
      } finally {
        _isLoggingOut = false;
      }
    }
    if (storageFailures.isNotEmpty) {
      _storageTrusted = false;
      throw SecureSessionStorageException(storageFailures);
    }
  }
}
