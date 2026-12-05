import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/core/network/api_configuration.dart';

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

void main() {
  test(
    'resolves bootstrap and login paths exactly once from the API origin',
    () async {
      final requests = <http.Request>[];
      final client = ApiClient(
        baseUrl: 'https://erp-api.salgar.in/',
        httpClient: MockClient((request) async {
          requests.add(request);
          return http.Response('{}', 200);
        }),
        authOverride: AuthService(),
      );

      await client.get('/api/v1/bootstrap');
      await client.post('/api/v1/auth/login');

      expect(requests.map((request) => '${request.method} ${request.url}'), [
        'GET https://erp-api.salgar.in/api/v1/bootstrap',
        'POST https://erp-api.salgar.in/api/v1/auth/login',
      ]);
    },
  );

  test('rejects API base URLs containing a path or non-origin components', () {
    for (final baseUrl in [
      'https://erp-api.salgar.in/api/v1',
      'https://erp-api.salgar.in/api/v1/',
      'https://user:password@erp-api.salgar.in',
      'https://erp-api.salgar.in?version=1',
      'https://erp-api.salgar.in#fragment',
      'ftp://erp-api.salgar.in',
    ]) {
      expect(
        () => ApiClient(baseUrl: baseUrl),
        throwsA(isA<ApiConfigurationException>()),
        reason: 'Rejected invalid API origin: $baseUrl',
      );
    }
  });

  test(
    'bootstrap, login and authenticated requests use the configured origin',
    () async {
      const baseUrl = 'https://erp-api.salgar.in';
      final storage = _MemorySecureStorage();
      final requests = <http.Request>[];
      late AuthService auth;
      final client = MockClient((request) async {
        requests.add(request);
        switch (request.url.path) {
          case '/api/v1/bootstrap':
            return http.Response(
              jsonEncode({
                'success': true,
                'deployment': {'apiVersion': 'v1'},
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          case '/api/v1/auth/login':
            return http.Response(
              jsonEncode({
                'success': true,
                'contextType': 'platform',
                'destination': '/platform',
                'accessToken': 'test-access-token',
                'refreshToken': 'test-refresh-token',
                'expiresAt': DateTime.now()
                    .add(const Duration(hours: 1))
                    .toIso8601String(),
                'tokenType': 'bearer',
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          case '/api/v1/auth/me':
            return http.Response(
              jsonEncode({
                'user': {'id': 'test-user'},
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          default:
            return http.Response('not found', 404);
        }
      });

      auth = AuthService(
        secureStorage: storage,
        apiClientFactory: (url) =>
            ApiClient(baseUrl: url, httpClient: client, authOverride: auth),
      );

      final bootstrap = await auth.bootstrap(baseUrl);
      expect(bootstrap?['deployment'], {'apiVersion': 'v1'});
      expect(await auth.login(baseUrl, 'synthetic-user', 'test-only'), isTrue);
      expect(auth.isAuthenticated, isTrue);
      expect(auth.contextType, 'platform');
      expect(auth.nextPostAuthRoute, '/platform');
      expect(await auth.loadMe(baseUrl), isTrue);

      expect(requests.map((request) => '${request.method} ${request.url}'), [
        'GET https://erp-api.salgar.in/api/v1/bootstrap',
        'POST https://erp-api.salgar.in/api/v1/auth/login',
        'GET https://erp-api.salgar.in/api/v1/auth/me',
      ]);
      final loginRequest = requests[1];
      expect(
        loginRequest.headers['content-type'],
        startsWith('application/json'),
      );
      expect(jsonDecode(loginRequest.body), {
        'identifier': 'synthetic-user',
        'password': 'test-only',
      });
      expect(loginRequest.headers.containsKey('authorization'), isFalse);
      expect(requests[2].headers['authorization'], 'Bearer test-access-token');
      expect(storage.values['access_token'], 'test-access-token');
      expect(storage.values['refresh_token'], 'test-refresh-token');
      expect(storage.values['session_api_origin'], baseUrl);
    },
  );

  test('network errors are not reported as invalid credentials', () async {
    late AuthService auth;
    final client = MockClient((_) async {
      throw StateError('synthetic transport failure');
    });
    auth = AuthService(
      secureStorage: _MemorySecureStorage(),
      apiClientFactory: (url) =>
          ApiClient(baseUrl: url, httpClient: client, authOverride: auth),
    );

    expect(
      await auth.login(
        'https://erp-api.salgar.in',
        'synthetic-user',
        'test-only',
      ),
      isFalse,
    );
    expect(auth.lastLoginError, contains('Unable to reach the ERP server'));
    expect(auth.lastLoginError, isNot('Incorrect username or password.'));
  });
}
