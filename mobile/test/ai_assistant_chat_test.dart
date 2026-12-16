import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _TestChatAuthProvider extends AuthProvider {
  @override
  String get token => '';

  @override
  bool get isAuthenticated => true;

  @override
  Future<void> autoDetectRealTimeGpsLocation() async {}

  @override
  Future<void> fetchCurrentUser() async {}

  @override
  void initSocket() {}
}

void main() {
  testWidgets('ChatTab renders AI Health Assistant, safety notice, starter prompts, and New Chat action',
      (WidgetTester tester) async {
    final auth = _TestChatAuthProvider();

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: auth,
        child: const MaterialApp(home: ChatTab()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('AI Health Assistant'), findsOneWidget);
    expect(find.textContaining('Educational info only'), findsOneWidget);
    expect(find.text('Ask LifeLink AI anything'), findsOneWidget);
    expect(find.byTooltip('New Chat'), findsOneWidget);
    expect(find.byTooltip('Chat History'), findsOneWidget);
    expect(find.text('Blood compatibility'), findsOneWidget);
    expect(find.text('Iron & nutrition'), findsOneWidget);
  });
}
