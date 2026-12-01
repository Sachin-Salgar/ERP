import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:get_it/get_it.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';

import 'test_utils.dart';

class _HrApiClient extends ApiClient {
  @override
  Future<http.Response> get(String path) async => http.Response(
        jsonEncode({
          'items': [
            {'id': 'employee-1', 'employee_no': 'EMP-001'},
          ],
        }),
        200,
      );
}

void main() {
  tearDown(() async {
    await GetIt.instance.reset();
  });

  testWidgets('renders HR records when the asynchronous load completes', (tester) async {
    tester.view.physicalSize = const Size(1200, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final apiClient = _HrApiClient();
    registerTestServices(apiClient: apiClient);
    GetIt.instance.registerSingleton<HrService>(
      HrService(apiClient: apiClient, auth: GetIt.instance<AuthService>()),
    );

    await tester.pumpWidget(const TestApp(child: HrScreen()));
    await tester.pumpAndSettle();

    expect(GetIt.instance<HrService>().data['employees'], hasLength(1));
    expect(find.text('EMP-001'), findsOneWidget);
  });
}
