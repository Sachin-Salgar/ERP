import 'package:flutter/material.dart';
import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/network/api_configuration.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    ApiConfiguration.baseUrl;
  } on ApiConfigurationException catch (error) {
    runApp(_ApiConfigurationErrorApp(message: error.message));
    return;
  }
  await App.init();
  runApp(const App());
}

class _ApiConfigurationErrorApp extends StatelessWidget {
  final String message;

  const _ApiConfigurationErrorApp({required this.message});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.cloud_off_outlined, size: 48),
                    const SizedBox(height: 16),
                    Text(
                      'ERP server configuration error',
                      style: Theme.of(context).textTheme.headlineSmall,
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 12),
                    Text(message, textAlign: TextAlign.center),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
