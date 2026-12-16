import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

void main() {
  testWidgets('LifeLink App onboarding smoke test', (WidgetTester tester) async {
    // Build our app and trigger a frame.
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider()),
        ],
        child: const LifeLinkApp(),
      ),
    );

    // Verify that the splash branding texts exist
    expect(find.text('AI'), findsOneWidget);
    expect(find.text('Connecting Lives. Saving Lives.'), findsOneWidget);

    // Let the splash screen timer finish cleanly
    await tester.pump(const Duration(milliseconds: 3000));
  });
}
