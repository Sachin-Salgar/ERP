import 'package:flutter_test/flutter_test.dart';
import 'package:new_erp_final_frontend/core/network/api_configuration.dart';

void main() {
  group('API configuration', () {
    test('rejects missing configuration rather than using a fallback', () {
      expect(
        () => ApiConfiguration.normalizeBaseUrl(''),
        throwsA(
          isA<ApiConfigurationException>().having(
            (error) => error.message,
            'message',
            contains('API_BASE_URL is required'),
          ),
        ),
      );
    });

    test('resolves the compile-time API_BASE_URL or fails closed', () {
      const injected = String.fromEnvironment('API_BASE_URL');
      if (injected.isEmpty) {
        expect(
          () => ApiConfiguration.baseUrl,
          throwsA(isA<ApiConfigurationException>()),
        );
      } else {
        expect(
          ApiConfiguration.baseUrl,
          ApiConfiguration.normalizeBaseUrl(injected),
        );
      }
    });

    test('normalizes an origin with a trailing slash', () {
      expect(
        ApiConfiguration.normalizeBaseUrl('https://erp-api.salgar.in/'),
        'https://erp-api.salgar.in',
      );
    });

    test('resolves the current production origin', () {
      expect(
        ApiConfiguration.normalizeBaseUrl(
          'https://erp-api.salgar.in',
          requireHttps: true,
        ),
        'https://erp-api.salgar.in',
      );
    });

    test('rejects insecure origins for production builds', () {
      expect(
        () => ApiConfiguration.normalizeBaseUrl(
          'http://localhost:3000',
          requireHttps: true,
        ),
        throwsA(
          isA<ApiConfigurationException>().having(
            (error) => error.message,
            'message',
            contains('must use HTTPS'),
          ),
        ),
      );
    });

    test('rejects invalid URLs and non-origin components', () {
      for (final value in [
        'not a URL',
        'ftp://erp-api.salgar.in',
        'https://user:password@erp-api.salgar.in',
        'https://erp-api.salgar.in/api/v1',
        'https://erp-api.salgar.in?version=1',
        'https://erp-api.salgar.in#fragment',
      ]) {
        expect(
          () => ApiConfiguration.normalizeBaseUrl(value),
          throwsA(isA<ApiConfigurationException>()),
          reason: 'Rejected invalid API origin',
        );
      }
    });
  });
}
