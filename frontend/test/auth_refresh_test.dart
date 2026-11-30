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

void main() {
  test('persists and reuses the rotated refresh token', () async {
    final storage = _MemorySecureStorage()
      ..values['access_token'] = 'access-0'
      ..values['refresh_token'] = 'refresh-0'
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
      apiClientFactory: (baseUrl) => ApiClient(
        baseUrl: baseUrl,
        httpClient: client,
        authOverride: auth,
      ),
    );

    await auth.init();
    await auth.bootstrap('https://erp.example.com');

    expect(await auth.tryRefresh(), isTrue);
    expect(storage.values['refresh_token'], 'refresh-1');

    expect(await auth.tryRefresh(), isTrue);
    expect(refreshTokensSent, ['refresh-0', 'refresh-1']);
    expect(storage.values['refresh_token'], 'refresh-2');
  });
}
