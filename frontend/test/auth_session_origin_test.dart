import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';

class _MemorySecureStorage implements SecureStorageLike {
  final Map<String, String> values = {};

  @override
  Future<String?> read({required String key}) async => values[key];

  @override
  Future<void> write({required String key, required String value}) async {
    values[key] = value;
  }

  @override
  Future<void> delete({required String key}) async {
    values.remove(key);
  }
}

class _PausedAccessTokenStorage extends _MemorySecureStorage {
  final accessTokenWriteStarted = Completer<void>();
  final resumeAccessTokenWrite = Completer<void>();

  @override
  Future<void> write({required String key, required String value}) async {
    if (key == 'access_token' &&
        value == 'refreshed-access-token' &&
        !accessTokenWriteStarted.isCompleted) {
      accessTokenWriteStarted.complete();
      await resumeAccessTokenWrite.future;
    }
    await super.write(key: key, value: value);
  }
}

class _PausedLoginStorage extends _MemorySecureStorage {
  final accessTokenWriteStarted = Completer<void>();
  final resumeAccessTokenWrite = Completer<void>();

  @override
  Future<void> write({required String key, required String value}) async {
    if (key == 'access_token' &&
        value == 'old-access-token' &&
        !accessTokenWriteStarted.isCompleted) {
      accessTokenWriteStarted.complete();
      await resumeAccessTokenWrite.future;
    }
    await super.write(key: key, value: value);
  }
}

void main() {
  test('restores a session when its canonical API origin matches', () async {
    const origin = 'https://erp-api.salgar.in';
    final storage = _MemorySecureStorage()
      ..values.addAll({
        'session_state': 'valid',
        'access_token': 'matching-access-token',
        'refresh_token': 'matching-refresh-token',
        'session_api_origin': '$origin/',
        'expires_at': DateTime.now()
            .add(const Duration(hours: 1))
            .toIso8601String(),
        'context_type': 'platform',
      });
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path == '/api/v1/auth/me') {
        return http.Response(
          jsonEncode({
            'user': {'id': 'user-1'},
          }),
          200,
        );
      }
      return http.Response('not found', 404);
    });

    late AuthService auth;
    auth = AuthService(
      secureStorage: storage,
      apiClientFactory: (baseUrl) =>
          ApiClient(baseUrl: baseUrl, httpClient: client, authOverride: auth),
    );

    await auth.init(origin);

    expect(await auth.restoreSession(origin), isTrue);
    expect(requests, hasLength(1));
    expect(requests.single.url.path, '/api/v1/auth/me');
    expect(
      requests.single.headers['authorization'],
      'Bearer matching-access-token',
    );
    expect(storage.values['session_api_origin'], '$origin/');
  });

  test(
    'clears old credentials before requests to a different API origin',
    () async {
      const oldOrigin = 'https://old.erp.example';
      const newOrigin = 'https://new.erp.example';
      final storage = _MemorySecureStorage()
        ..values.addAll({
          'session_state': 'valid',
          'access_token': 'old-access-token',
          'refresh_token': 'old-refresh-token',
          'session_api_origin': oldOrigin,
          'expires_at': DateTime.now()
              .add(const Duration(hours: 1))
              .toIso8601String(),
          'tenant_id': 'old-tenant',
          'context_type': 'tenant',
          'branch_id': 'old-branch',
        });
      final requests = <http.Request>[];
      final client = MockClient((request) async {
        requests.add(request);
        return http.Response('unauthorized', 401);
      });

      late AuthService auth;
      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (baseUrl) =>
            ApiClient(baseUrl: baseUrl, httpClient: client, authOverride: auth),
      );

      await auth.init(newOrigin);
      final api = ApiClient(
        baseUrl: newOrigin,
        httpClient: client,
        authOverride: auth,
      );
      await api.get('/api/v1/bootstrap');

      expect(storage.values, isEmpty);
      expect(auth.accessToken, isNull);
      expect(auth.currentTenantId, isNull);
      expect(auth.currentBranchId, isNull);
      expect(auth.contextType, isNull);
      expect(requests, hasLength(1));
      expect(requests.single.url.origin, newOrigin);
      expect(requests.single.headers.containsKey('authorization'), isFalse);
      expect(requests.single.body, isEmpty);
      expect(await auth.tryRefresh(), isFalse);
      expect(requests, hasLength(1));
      expect(
        requests.every(
          (request) =>
              !request.headers.values.join(' ').contains('old-access-token') &&
              !request.body.contains('old-refresh-token'),
        ),
        isTrue,
      );
    },
  );

  test('does not restore a legacy session without an API origin', () async {
    final storage = _MemorySecureStorage()
      ..values.addAll({
        'access_token': 'legacy-access-token',
        'refresh_token': 'legacy-refresh-token',
        'expires_at': DateTime.now()
            .add(const Duration(hours: 1))
            .toIso8601String(),
        'tenant_id': 'legacy-tenant',
        'context_type': 'tenant',
      });
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      return http.Response('ok', 200);
    });

    late AuthService auth;
    auth = AuthService(
      secureStorage: storage,
      apiClientFactory: (baseUrl) =>
          ApiClient(baseUrl: baseUrl, httpClient: client, authOverride: auth),
    );

    await auth.init('https://new.erp.example');
    await ApiClient(
      baseUrl: 'https://new.erp.example',
      httpClient: client,
      authOverride: auth,
    ).get('/api/v1/bootstrap');

    expect(storage.values, isEmpty);
    expect(storage.values.containsKey('access_token'), isFalse);
    expect(storage.values.containsKey('refresh_token'), isFalse);
    expect(auth.accessToken, isNull);
    expect(auth.currentTenantId, isNull);
    expect(requests, hasLength(1));
    expect(requests.single.headers.containsKey('authorization'), isFalse);
  });

  test(
    'does not store a login response after the API origin changes',
    () async {
      const oldOrigin = 'https://old.erp.example';
      const newOrigin = 'https://new.erp.example';
      final storage = _MemorySecureStorage();
      final loginStarted = Completer<void>();
      final loginResponse = Completer<http.Response>();
      final newOriginRequests = <http.Request>[];
      final oldClient = MockClient((request) {
        loginStarted.complete();
        return loginResponse.future;
      });
      final newClient = MockClient((request) async {
        newOriginRequests.add(request);
        return http.Response('ok', 200);
      });

      late AuthService auth;
      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (baseUrl) => ApiClient(
          baseUrl: baseUrl,
          httpClient: baseUrl == oldOrigin ? oldClient : newClient,
          authOverride: auth,
        ),
      );

      final login = auth.login(oldOrigin, 'user@example.com', 'Password123');
      await loginStarted.future;
      await ApiClient(
        baseUrl: newOrigin,
        httpClient: newClient,
        authOverride: auth,
      ).get('/api/v1/bootstrap');

      loginResponse.complete(
        http.Response(
          jsonEncode({
            'accessToken': 'old-access-token',
            'refreshToken': 'old-refresh-token',
            'expiresAt': DateTime.now()
                .add(const Duration(hours: 1))
                .toIso8601String(),
            'contextType': 'tenant',
            'user': {'id': 'user-1', 'tenantId': 'tenant-1'},
          }),
          200,
        ),
      );

      expect(await login, isFalse);
      expect(storage.values, isEmpty);
      expect(newOriginRequests, hasLength(1));
      expect(
        newOriginRequests.single.headers.containsKey('authorization'),
        isFalse,
      );
      expect(newOriginRequests.single.body, isEmpty);
    },
  );

  test(
    'clears an in-flight login write before requests to a new API origin',
    () async {
      const oldOrigin = 'https://old.erp.example';
      const newOrigin = 'https://new.erp.example';
      final storage = _PausedLoginStorage();
      final newOriginRequests = <http.Request>[];
      final oldClient = MockClient((request) async {
        return http.Response(
          jsonEncode({
            'accessToken': 'old-access-token',
            'refreshToken': 'old-refresh-token',
            'expiresAt': DateTime.now()
                .add(const Duration(hours: 1))
                .toIso8601String(),
            'contextType': 'tenant',
            'user': {'id': 'user-1', 'tenantId': 'tenant-1'},
          }),
          200,
        );
      });
      final newClient = MockClient((request) async {
        newOriginRequests.add(request);
        return http.Response('ok', 200);
      });

      late AuthService auth;
      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (baseUrl) => ApiClient(
          baseUrl: baseUrl,
          httpClient: baseUrl == oldOrigin ? oldClient : newClient,
          authOverride: auth,
        ),
      );

      final login = auth.login(oldOrigin, 'user@example.com', 'Password123');
      await storage.accessTokenWriteStarted.future;
      final bootstrap = ApiClient(
        baseUrl: newOrigin,
        httpClient: newClient,
        authOverride: auth,
      ).get('/api/v1/bootstrap');
      await Future<void>.delayed(Duration.zero);

      expect(auth.accessToken, isNull);
      expect(newOriginRequests, isEmpty);
      storage.resumeAccessTokenWrite.complete();

      expect(await login, isFalse);
      await bootstrap;
      expect(storage.values, isEmpty);
      expect(storage.values.containsKey('access_token'), isFalse);
      expect(storage.values.containsKey('refresh_token'), isFalse);
      expect(newOriginRequests, hasLength(1));
      expect(newOriginRequests.single.url.origin, newOrigin);
      expect(
        newOriginRequests.single.headers.containsKey('authorization'),
        isFalse,
      );
    },
  );

  test(
    'origin change waits for in-flight refresh before clearing the old session',
    () async {
      const oldOrigin = 'https://old.erp.example';
      const newOrigin = 'https://new.erp.example';
      final storage = _PausedAccessTokenStorage()
        ..values.addAll({
          'session_state': 'valid',
          'access_token': 'old-access-token',
          'refresh_token': 'old-refresh-token',
          'session_api_origin': oldOrigin,
          'expires_at': DateTime.now()
              .add(const Duration(hours: 1))
              .toIso8601String(),
        });
      final newOriginRequests = <http.Request>[];
      final oldClient = MockClient((request) async {
        expect(request.url.origin, oldOrigin);
        return http.Response(
          jsonEncode({
            'accessToken': 'refreshed-access-token',
            'refreshToken': 'refreshed-refresh-token',
            'expiresAt': DateTime.now()
                .add(const Duration(hours: 1))
                .toIso8601String(),
          }),
          200,
        );
      });
      final newClient = MockClient((request) async {
        newOriginRequests.add(request);
        return http.Response('ok', 200);
      });

      late AuthService auth;
      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (baseUrl) => ApiClient(
          baseUrl: baseUrl,
          httpClient: baseUrl == oldOrigin ? oldClient : newClient,
          authOverride: auth,
        ),
      );
      await auth.init(oldOrigin);

      final refresh = auth.tryRefresh();
      await storage.accessTokenWriteStarted.future;
      final bootstrap = ApiClient(
        baseUrl: newOrigin,
        httpClient: newClient,
        authOverride: auth,
      ).get('/api/v1/bootstrap');
      storage.resumeAccessTokenWrite.complete();

      expect(await refresh, isFalse);
      await bootstrap;
      expect(storage.values, isEmpty);
      expect(storage.values.containsKey('access_token'), isFalse);
      expect(storage.values.containsKey('refresh_token'), isFalse);
      expect(auth.accessToken, isNull);
      expect(newOriginRequests, hasLength(1));
      expect(newOriginRequests.single.url.origin, newOrigin);
      expect(newOriginRequests.single.url.path, '/api/v1/bootstrap');
      expect(
        newOriginRequests.single.headers.containsKey('authorization'),
        isFalse,
      );
      expect(newOriginRequests.single.body, isEmpty);
    },
  );
}
