import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _TestAuth extends AuthProvider {
  final Map<String, dynamic> _fakeUser;
  final String _fakeRole;
  final double _lat;
  final double _lon;

  _TestAuth({
    required Map<String, dynamic> user,
    required String role,
    this.lat = 13.0291,
    this.lon = 80.0349,
  })  : _fakeUser = user,
        _fakeRole = role,
        _lat = lat,
        _lon = lon;

  final double lat;
  final double lon;

  @override
  String get token => '';

  @override
  Map<String, dynamic>? get user => _fakeUser;

  @override
  String get role => _fakeRole;

  @override
  bool get isDonor => _fakeRole == 'DONOR';

  @override
  bool get isUser => _fakeRole == 'REQUEST_BLOOD_USER';

  @override
  double get userLat => _lat;

  @override
  double get userLon => _lon;

  @override
  String get userAddress => 'Chennai';
}

void main() {
  group('Complete Workflow Widget Checks', () {
    testWidgets('SosTab asks for confirmation dialog before submitting emergency SOS', (tester) async {
      final auth = _TestAuth(
        role: 'REQUEST_BLOOD_USER',
        user: {'_id': 'u1', 'name': 'Test User', 'role': 'REQUEST_BLOOD_USER', 'bloodGroup': 'O+'},
      );

      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const SosTab(),
          ),
        ),
      );

      final submitBtn = find.text('SUBMIT BLOOD REQUEST NOW');
      expect(submitBtn, findsOneWidget);
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(find.text('Confirm Emergency SOS?'), findsOneWidget);
      expect(find.text('Activate SOS'), findsOneWidget);
      expect(find.text('Cancel'), findsOneWidget);

      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(find.text('Confirm Emergency SOS?'), findsNothing);
    });

    testWidgets('DonateBloodScreen uses genuine lab report input with no hardcoded sample files', (tester) async {
      final auth = _TestAuth(
        role: 'DONOR',
        user: {'_id': 'd1', 'name': 'Test Donor', 'role': 'DONOR', 'bloodGroup': 'B+'},
      );

      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const DonateBloodScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('CBC_Lab_Report_2026.pdf'), findsNothing);
      expect(find.text('Blood_Test_Scan.jpg'), findsNothing);
      expect(find.text('Extract Report Values with AI'), findsOneWidget);
      expect(find.text('Lab Report Metrics (from your report)'), findsOneWidget);
    });

    testWidgets('MainDashboard includes Banks tab for both Request Blood User and Blood Donor', (tester) async {
      for (final role in ['REQUEST_BLOOD_USER', 'DONOR']) {
        final auth = _TestAuth(
          role: role,
          user: {'_id': 'x1', 'name': 'Role Test', 'role': role, 'bloodGroup': 'O+'},
        );
        await tester.pumpWidget(
          ChangeNotifierProvider<AuthProvider>.value(
            value: auth,
            child: MaterialApp(
              theme: ThemeData.dark(),
              home: const MainDashboard(),
            ),
          ),
        );
        await tester.pump();
        expect(find.text('Banks'), findsOneWidget);
      }
    });
  });
}
