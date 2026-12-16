import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _UnauthTestAuthProvider extends AuthProvider {
  @override
  String get token => '';

  @override
  bool get isAuthenticated => false;

  @override
  Future<void> autoDetectRealTimeGpsLocation() async {}

  @override
  Future<void> fetchCurrentUser() async {}

  @override
  void initSocket() {}
}

void main() {
  testWidgets('NearbyDonorsTab never renders hardcoded fake fallback donors',
      (WidgetTester tester) async {
    final auth = _UnauthTestAuthProvider();

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: auth,
        child: const MaterialApp(home: NearbyDonorsTab()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Mula Niharika'), findsNothing);
    expect(find.text('Niharika reddy'), findsNothing);
    expect(find.text('Sai Kumar'), findsNothing);
    expect(find.text('No verified available donors found'), findsOneWidget);
  });
}
