import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';

const _origin = 'https://erp.example.com';

class _MemorySecureStorage implements SecureStorageLike {
  final Map<String, String> values = {};
  final List<String> deleteAttempts = [];
  String? failWriteKey;
  String? failDeleteKey;
  bool failWriteOnce = true;
  bool failDeleteOnce = true;

  @override
  Future<String?> read({required String key}) async => values[key];

  @override
  Future<void> write({required String key, required String value}) async {
    if (key == failWriteKey && failWriteOnce) {
      failWriteOnce = false;
      throw StateError('synthetic write failure');
    }
    values[key] = value;
  }

  @override
  Future<void> delete({required String key}) async {
    deleteAttempts.add(key);
    if (key == failDeleteKey && failDeleteOnce) {
      failDeleteOnce = false;
      throw StateError('synthetic delete failure');
    }
    values.remove(key);
  }
}

class _BlockedAccessWriteStorage extends _MemorySecureStorage {
  final blockedWrite = Completer<void>();

  @override
  Future<void> write({required String key, required String value}) {
    if (key == 'access_token') return blockedWrite.future;
    return super.write(key: key, value: value);
  }
}

Map<String, dynamic> _loginBody() => {
  'accessToken': 'new-access-token',
  'refreshToken': 'new-refresh-token',
  'expiresAt': DateTime.now().add(const Duration(hours: 1)).toIso8601String(),
  'contextType': 'platform',
};

Map<String, dynamic> _selectionBody() => {
  'resolution': 'SELECT',
  'pendingSelectionToken': 'pending-selection-token',
  'contexts': [
    {'type': 'tenant', 'contextRef': 'tenant-ref', 'label': 'Tenant'},
  ],
};

AuthService _service(
  SecureStorageLike storage,
  MockClient client, {
  Duration storageTimeout = const Duration(seconds: 5),
}) {
  late AuthService auth;
  auth = AuthService(
    secureStorage: storage,
    storageOperationTimeout: storageTimeout,
    apiClientFactory: (baseUrl) =>
        ApiClient(baseUrl: baseUrl, httpClient: client, authOverride: auth),
  );
  return auth;
}

void main() {
  test('late login response cannot recreate a session after logout', () async {
    final storage = _MemorySecureStorage();
    final requestStarted = Completer<void>();
    final response = Completer<http.Response>();
    final client = MockClient((request) {
      if (request.url.path == '/api/v1/auth/login') {
        requestStarted.complete();
        return response.future;
      }
      return Future.value(http.Response('ok', 200));
    });
    final auth = _service(storage, client);

    final login = auth.login(_origin, 'user', 'password');
    await requestStarted.future;
    await auth.logout();
    response.complete(http.Response(jsonEncode(_loginBody()), 200));

    expect(await login, isFalse);
    expect(auth.accessToken, isNull);
    expect(auth.isAuthenticated, isFalse);
    expect(storage.values.containsKey('session_state'), isFalse);
    expect(storage.values.containsKey('access_token'), isFalse);
    expect(storage.values.containsKey('refresh_token'), isFalse);
  });

  test(
    'late context-selection response cannot recreate a session after logout',
    () async {
      final storage = _MemorySecureStorage();
      final selectionStarted = Completer<void>();
      final selectionResponse = Completer<http.Response>();
      final client = MockClient((request) {
        if (request.url.path == '/api/v1/auth/login') {
          return Future.value(http.Response(jsonEncode(_selectionBody()), 200));
        }
        if (request.url.path == '/api/v1/auth/select-context') {
          selectionStarted.complete();
          return selectionResponse.future;
        }
        return Future.value(http.Response('ok', 200));
      });
      final auth = _service(storage, client);
      await auth.login(_origin, 'user', 'password');
      expect(auth.hasPendingSelection, isTrue);

      final selection = auth.selectContext(_origin, 'tenant-ref');
      await selectionStarted.future;
      await auth.logout();
      selectionResponse.complete(http.Response(jsonEncode(_loginBody()), 200));

      expect(await selection, isFalse);
      expect(auth.accessToken, isNull);
      expect(auth.hasPendingSelection, isFalse);
      expect(storage.values.containsKey('session_state'), isFalse);
      expect(storage.values.containsKey('access_token'), isFalse);
    },
  );

  test('normal login and logout continue to work', () async {
    final storage = _MemorySecureStorage();
    final client = MockClient((request) async {
      if (request.url.path == '/api/v1/auth/login') {
        return http.Response(jsonEncode(_loginBody()), 200);
      }
      return http.Response('ok', 200);
    });
    final auth = _service(storage, client);

    expect(await auth.login(_origin, 'user', 'password'), isTrue);
    expect(auth.isAuthenticated, isTrue);
    expect(storage.values['session_api_origin'], _origin);
    await auth.logout();
    expect(auth.isAuthenticated, isFalse);
    expect(auth.accessToken, isNull);
    expect(storage.values.containsKey('session_state'), isFalse);
    expect(storage.values.containsKey('access_token'), isFalse);
  });

  for (final key in ['access_token', 'refresh_token', 'session_api_origin']) {
    test('login fails closed when writing $key fails', () async {
      final storage = _MemorySecureStorage()..failWriteKey = key;
      final client = MockClient((request) async {
        if (request.url.path == '/api/v1/auth/login') {
          return http.Response(jsonEncode(_loginBody()), 200);
        }
        return http.Response('ok', 200);
      });
      final auth = _service(storage, client);

      expect(await auth.login(_origin, 'user', 'password'), isFalse);
      expect(auth.isAuthenticated, isFalse);
      expect(auth.accessToken, isNull);
      expect(storage.values.containsKey('session_state'), isFalse);
      expect(storage.values.containsKey('access_token'), isFalse);
      expect(storage.values.containsKey('refresh_token'), isFalse);
      expect(storage.values.containsKey('session_api_origin'), isFalse);
    });
  }

  for (final key in ['access_token', 'refresh_token', 'session_api_origin']) {
    test('logout attempts all cleanup when deleting $key fails', () async {
      final storage = _MemorySecureStorage()
        ..failDeleteKey = key
        ..values.addAll({
          'session_state': 'valid',
          'access_token': 'existing-access-token',
          'refresh_token': 'existing-refresh-token',
          'session_api_origin': _origin,
          'expires_at': DateTime.now()
              .add(const Duration(hours: 1))
              .toIso8601String(),
        });
      final client = MockClient((_) async => http.Response('ok', 200));
      final auth = _service(storage, client);
      await auth.init(_origin);

      await expectLater(
        auth.logout(),
        throwsA(isA<SecureSessionStorageException>()),
      );
      expect(auth.accessToken, isNull);
      expect(storage.values.containsKey('session_state'), isFalse);
      expect(storage.values['session_invalidation'], 'invalid');
      expect(
        storage.deleteAttempts.toSet(),
        containsAll([
          'access_token',
          'refresh_token',
          'expires_at',
          'tenant_id',
          'context_type',
          'branch_id',
          'session_api_origin',
          'session_state',
        ]),
      );

      final nextAuth = _service(storage, client);
      await nextAuth.init(_origin);
      expect(nextAuth.accessToken, isNull);
      expect(nextAuth.isAuthenticated, isFalse);
    });
  }

  test('a permanently stalled storage write keeps auth fail-closed', () async {
    final storage = _BlockedAccessWriteStorage();
    final client = MockClient((request) async {
      if (request.url.path == '/api/v1/auth/login') {
        return http.Response(jsonEncode(_loginBody()), 200);
      }
      return http.Response('ok', 200);
    });
    final auth = _service(
      storage,
      client,
      storageTimeout: const Duration(milliseconds: 20),
    );

    expect(await auth.login(_origin, 'user', 'password'), isFalse);
    expect(auth.accessToken, isNull);
    expect(auth.isAuthenticated, isFalse);
    expect(storage.values.containsKey('session_state'), isFalse);
    expect(storage.values['session_invalidation'], 'invalid');
    await expectLater(
      auth.prepareForApiOrigin(_origin),
      throwsA(isA<SecureSessionStorageException>()),
    );
    await expectLater(
      auth.logout().timeout(const Duration(seconds: 1)),
      throwsA(isA<SecureSessionStorageException>()),
    );
    expect(auth.accessToken, isNull);
  });
}
