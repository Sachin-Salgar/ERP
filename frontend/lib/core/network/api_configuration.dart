class ApiConfiguration {
  const ApiConfiguration._();

  static const String _buildTimeBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
  );
  static const bool _isReleaseBuild = bool.fromEnvironment('dart.vm.product');

  static String get baseUrl =>
      normalizeBaseUrl(_buildTimeBaseUrl, requireHttps: _isReleaseBuild);

  static String normalizeBaseUrl(
    String value, {
    bool requireHttps = _isReleaseBuild,
  }) {
    final normalized = value.trim();
    if (normalized.isEmpty) {
      throw const ApiConfigurationException(
        'API_BASE_URL is required. Configure the backend origin for this '
        'installation at build time.',
      );
    }

    final uri = Uri.tryParse(normalized);
    if (uri == null ||
        !uri.hasScheme ||
        !uri.hasAuthority ||
        !{'http', 'https'}.contains(uri.scheme.toLowerCase()) ||
        uri.host.isEmpty ||
        uri.authority.contains('@') ||
        (uri.path.isNotEmpty && uri.path != '/') ||
        uri.hasQuery ||
        uri.hasFragment) {
      throw const ApiConfigurationException(
        'API_BASE_URL must be an HTTP(S) origin without credentials, path, '
        'query, or fragment.',
      );
    }

    if (requireHttps && uri.scheme.toLowerCase() != 'https') {
      throw const ApiConfigurationException(
        'Release API_BASE_URL must use HTTPS.',
      );
    }

    return Uri(
      scheme: uri.scheme.toLowerCase(),
      host: uri.host,
      port: uri.hasPort ? uri.port : null,
    ).toString();
  }
}

class ApiConfigurationException implements Exception {
  final String message;

  const ApiConfigurationException(this.message);

  @override
  String toString() => message;
}
