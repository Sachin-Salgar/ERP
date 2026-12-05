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
        value == 'access-1' &&
        !accessTokenWriteStarted.isCompleted) {
      accessTokenWriteStarted.complete();
      await resumeAccessTokenWrite.future;
    }
    await super.write(key: key, value: value);
  }
}

class _FailRotatedRefreshStorage extends _MemorySecureStorage {
  @override
  Future<void> write({required String key, required String value}) async {
    if (key == 'refresh_token' && value == 'refresh-1') {
      throw StateError('synthetic rotated refresh-token write failure');
    }
    await super.write(key: key, value: value);
  }
}

void main() {
  test('persists and reuses the rotated refresh token', () async {
    final storage = _MemorySecureStorage()
      ..values['session_state'] = 'valid'
      ..values['access_token'] = 'access-0'
      ..values['refresh_token'] = 'refresh-0'
      ..values['session_api_origin'] = 'https://erp.example.com'
      ..values['expires_at'] = DateTime.now()
          .add(const Duration(minutes: 30))
          .toIso8601String();
    final refreshTokensSent = <String>[];
    var refreshCount = 0;

    final client = MockClient((request) async {
      if (request.url.path == '/api/v1/bootstrap') {
        return http.Response(
          jsonEncode({
            'success': true,
            'deployment': {'environment': 'test'},
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }

      if (request.url.path == '/api/v1/auth/refresh') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        refreshTokensSent.add(body['refreshToken'] as String);
        refreshCount += 1;
        return http.Response(
          jsonEncode({
            'success': true,
            'accessToken': 'access-$refreshCount',
            'refreshToken': 'refresh-$refreshCount',
            'expiresAt': DateTime.now()
                .add(const Duration(hours: 1))
                .toIso8601String(),
            'tokenType': 'bearer',
          }),
          200,
          headers: {'content-type': 'application/json'},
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

    await auth.init('https://erp.example.com');
    await auth.bootstrap('https://erp.example.com');

    expect(await auth.tryRefresh(), isTrue);
    expect(storage.values['refresh_token'], 'refresh-1');

    expect(await auth.tryRefresh(), isTrue);
    expect(refreshTokensSent, ['refresh-0', 'refresh-1']);
    expect(storage.values['refresh_token'], 'refresh-2');
  });

  test(
    'logout waits for an in-flight refresh before clearing persisted state',
    () async {
      const origin = 'https://erp.example.com';
      final storage = _PausedAccessTokenStorage()
        ..values.addAll({
          'session_state': 'valid',
          'access_token': 'access-0',
          'refresh_token': 'refresh-0',
          'session_api_origin': origin,
          'expires_at': DateTime.now()
              .add(const Duration(minutes: 30))
              .toIso8601String(),
        });
      final logoutStarted = Completer<void>();
      final paths = <String>[];
      final client = MockClient((request) async {
        paths.add(request.url.path);
        if (request.url.path == '/api/v1/auth/refresh') {
          return http.Response(
            jsonEncode({
              'accessToken': 'access-1',
              'refreshToken': 'refresh-1',
              'expiresAt': DateTime.now()
                  .add(const Duration(hours: 1))
                  .toIso8601String(),
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/auth/logout') {
          logoutStarted.complete();
          return http.Response('ok', 200);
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

      final refresh = auth.tryRefresh();
      await storage.accessTokenWriteStarted.future;

      var logoutCompleted = false;
      final logout = auth.logout().then((_) => logoutCompleted = true);
      try {
        await logoutStarted.future;
        expect(logoutCompleted, isFalse);
      } finally {
        storage.resumeAccessTokenWrite.complete();
      }

      expect(await refresh, isFalse);
      await logout;
      expect(auth.accessToken, isNull);
      expect(storage.values.containsKey('session_state'), isFalse);
      expect(storage.values.containsKey('access_token'), isFalse);
      expect(storage.values.containsKey('refresh_token'), isFalse);
      expect(paths, ['/api/v1/auth/refresh', '/api/v1/auth/logout']);
    },
  );

  test(
    'refresh storage failure clears auth state and remains explicit',
    () async {
      const origin = 'https://erp.example.com';
      final storage = _FailRotatedRefreshStorage()
        ..values.addAll({
          'session_state': 'valid',
          'access_token': 'access-0',
          'refresh_token': 'refresh-0',
          'session_api_origin': origin,
          'expires_at': DateTime.now()
              .add(const Duration(minutes: 30))
              .toIso8601String(),
        });
      final client = MockClient((request) async {
        if (request.url.path == '/api/v1/auth/refresh') {
          return http.Response(
            jsonEncode({
              'accessToken': 'access-1',
              'refreshToken': 'refresh-1',
              'expiresAt': DateTime.now()
                  .add(const Duration(hours: 1))
                  .toIso8601String(),
            }),
            200,
          );
        }
        return http.Response('ok', 200);
      });
      late AuthService auth;
      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (baseUrl) =>
            ApiClient(baseUrl: baseUrl, httpClient: client, authOverride: auth),
      );
      await auth.init(origin);

      await expectLater(
        auth.tryRefresh(),
        throwsA(isA<SecureSessionStorageException>()),
      );
      expect(auth.accessToken, isNull);
      expect(auth.isAuthenticated, isFalse);
      expect(storage.values.containsKey('session_state'), isFalse);
      expect(storage.values.containsKey('access_token'), isFalse);
      expect(storage.values.containsKey('refresh_token'), isFalse);
    },
  );
}
