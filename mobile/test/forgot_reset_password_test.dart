import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _MockResetAuthProvider extends AuthProvider {
  bool simulateEmailConfigured = false;
  bool simulateRegisteredEmail = true;
  bool simulateValidToken = true;
  bool logoutCalled = false;
  String lastRequestedEmail = '';
  String lastResetPassword = '';

  @override
  Future<Map<String, dynamic>> requestPasswordReset(String email) async {
    lastRequestedEmail = email;
    if (!simulateEmailConfigured) {
      return {
        'success': false,
        'emailSent': false,
        'errorType': 'EMAIL_NOT_CONFIGURED',
        'message': 'Password reset email delivery is not configured on the backend server.',
      };
    }
    return {
      'success': true,
      'emailSent': true,
      'message': 'If an account is registered with that email address, a password reset link has been sent. Please check your inbox and spam folder.',
    };
  }

  @override
  Future<Map<String, dynamic>> validateResetToken(String token) async {
    if (token.trim().isEmpty) {
      return {
        'success': false,
        'valid': false,
        'reason': 'invalid',
        'message': 'This password reset link is missing its security token.',
      };
    }
    if (!simulateValidToken) {
      return {
        'success': false,
        'valid': false,
        'reason': 'expired',
        'message': 'This password reset link has expired. Please request a new password reset link.',
      };
    }
    return {'success': true, 'valid': true};
  }

  @override
  Future<Map<String, dynamic>> confirmPasswordReset({
    required String token,
    required String newPassword,
    required String confirmPassword,
  }) async {
    lastResetPassword = newPassword;
    return {
      'success': true,
      'message': 'Password Reset Successful. You can now log in with your new password.',
    };
  }

  @override
  void logout() {
    logoutCalled = true;
  }
}

void main() {
  group('Forgot Password & Reset Password Helpers', () {
    test('extractPasswordResetToken extracts token from hash, query, and path links', () {
      expect(
        extractPasswordResetToken(Uri.parse('http://localhost:8080/#/reset-password?token=abc123tokenvalue')),
        'abc123tokenvalue',
      );
      expect(
        extractPasswordResetToken(Uri.parse('http://localhost:8080/?resetToken=direct789')),
        'direct789',
      );
      expect(
        extractPasswordResetToken(Uri.parse('http://localhost:8080/reset-password?token=path456')),
        'path456',
      );
      expect(
        extractPasswordResetToken(Uri.parse('https://lifelink.example.com/reset-password?token=applink999')),
        'applink999',
      );
      expect(
        extractPasswordResetToken(Uri.parse('lifelink://reset-password?token=mobile123')),
        'mobile123',
      );
      expect(
        isPasswordResetUri(Uri.parse('http://localhost:8080/#/reset-password')),
        isTrue,
      );
      expect(
        isPasswordResetUri(Uri.parse('http://localhost:8080/#/reset-password?token=abc')),
        isTrue,
      );
      expect(
        isPasswordResetUri(Uri.parse('https://lifelink.example.com/reset-password')),
        isTrue,
      );
      expect(
        isPasswordResetUri(Uri.parse('lifelink://reset-password?token=mobile123')),
        isTrue,
      );
      expect(
        isPasswordResetUri(Uri.parse('http://localhost:8080/')),
        isFalse,
      );
      expect(
        extractPasswordResetToken(Uri.parse('http://localhost:8080/')),
        isNull,
      );
    });

    test('validatePasswordStrengthMessage enforces strong passwords', () {
      expect(validatePasswordStrengthMessage('short'), isNotNull);
      expect(validatePasswordStrengthMessage('lowercase1!'), isNotNull);
      expect(validatePasswordStrengthMessage('UPPERCASE1!'), isNotNull);
      expect(validatePasswordStrengthMessage('NoNumberHere!'), isNotNull);
      expect(validatePasswordStrengthMessage('NoSpecial123'), isNotNull);
      expect(validatePasswordStrengthMessage('StrongPass!2026'), isNull);
    });
  });

  group('Forgot Password Dialog on AuthScreen', () {
    testWidgets('shows honest unconfigured email message instead of faking delivery', (tester) async {
      final mockAuth = _MockResetAuthProvider()..simulateEmailConfigured = false;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const AuthScreen(),
          ),
        ),
      );

      await tester.ensureVisible(find.text('Forgot Password?'));
      await tester.tap(find.text('Forgot Password?'));
      await tester.pumpAndSettle();

      await tester.enterText(find.widgetWithText(TextField, 'Registered Email Address'), 'user@example.com');
      await tester.tap(find.text('Send Reset Link'));
      await tester.pumpAndSettle();

      expect(mockAuth.lastRequestedEmail, 'user@example.com');
      expect(find.text('Password reset email delivery is not configured on the backend server.'), findsOneWidget);
      expect(find.text('Done'), findsNothing);
    });

    testWidgets('shows non-enumerating generic response for unknown email addresses', (tester) async {
      final mockAuth = _MockResetAuthProvider()
        ..simulateEmailConfigured = true
        ..simulateRegisteredEmail = false;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const AuthScreen(),
          ),
        ),
      );

      await tester.ensureVisible(find.text('Forgot Password?'));
      await tester.tap(find.text('Forgot Password?'));
      await tester.pumpAndSettle();

      await tester.enterText(find.widgetWithText(TextField, 'Registered Email Address'), 'missing@example.com');
      await tester.tap(find.text('Send Reset Link'));
      await tester.pumpAndSettle();

      expect(
        find.text('If an account is registered with that email address, a password reset link has been sent. Please check your inbox and spam folder.'),
        findsOneWidget,
      );
      expect(find.text('Done'), findsOneWidget);
    });

    testWidgets('shows success message when backend email delivery succeeds', (tester) async {
      final mockAuth = _MockResetAuthProvider()
        ..simulateEmailConfigured = true
        ..simulateRegisteredEmail = true;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const AuthScreen(),
          ),
        ),
      );

      await tester.ensureVisible(find.text('Forgot Password?'));
      await tester.tap(find.text('Forgot Password?'));
      await tester.pumpAndSettle();

      await tester.enterText(find.widgetWithText(TextField, 'Registered Email Address'), 'donor@example.com');
      await tester.tap(find.text('Send Reset Link'));
      await tester.pumpAndSettle();

      expect(
        find.text('If an account is registered with that email address, a password reset link has been sent. Please check your inbox and spam folder.'),
        findsOneWidget,
      );
      expect(find.text('Done'), findsOneWidget);
    });
  });

  group('ResetPasswordScreen Workflow', () {
    testWidgets('blocks expired/invalid reset link cleanly', (tester) async {
      final mockAuth = _MockResetAuthProvider()..simulateValidToken = false;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const ResetPasswordScreen(token: 'expired-token-value'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.text('This password reset link has expired. Please request a new password reset link.'),
        findsOneWidget,
      );
      expect(find.text('BACK TO LOGIN'), findsOneWidget);
    });

    testWidgets('validates strength/match and redirects to Login on success', (tester) async {
      final mockAuth = _MockResetAuthProvider()..simulateValidToken = true;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const ResetPasswordScreen(token: 'valid-token-value-1234567890123456'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Mismatch test
      await tester.enterText(find.widgetWithText(TextField, 'New Password'), 'StrongPass!2026');
      await tester.enterText(find.widgetWithText(TextField, 'Confirm New Password'), 'Different!2026');
      await tester.ensureVisible(find.text('RESET PASSWORD'));
      await tester.tap(find.text('RESET PASSWORD'));
      await tester.pumpAndSettle();
      expect(find.text('New password and confirm password do not match.'), findsOneWidget);

      // Valid matching strong password displays Password Reset Successful & redirects to AuthScreen
      await tester.enterText(find.widgetWithText(TextField, 'Confirm New Password'), 'StrongPass!2026');
      await tester.tap(find.text('RESET PASSWORD'));
      await tester.pump();
      expect(find.text('Password Reset Successful'), findsOneWidget);

      await tester.pumpAndSettle(const Duration(milliseconds: 1600));

      expect(mockAuth.lastResetPassword, 'StrongPass!2026');
      expect(mockAuth.logoutCalled, isTrue);
      expect(find.text('Welcome Back'), findsOneWidget);
      expect(
        find.text('Password Reset Successful. You can now log in with your new password.'),
        findsOneWidget,
      );
    });

    testWidgets('LifeLinkApp renders ResetPasswordScreen on /#/reset-password even without token', (tester) async {
      final mockAuth = _MockResetAuthProvider();
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: LifeLinkApp(
            overrideInitialUri: Uri.parse('http://localhost:8080/#/reset-password'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Reset Password'), findsOneWidget);
      expect(find.text('This password reset link is missing its security token.'), findsOneWidget);
      expect(find.text('BACK TO LOGIN'), findsOneWidget);
    });

    testWidgets('LifeLinkApp reads token from route and displays ResetPasswordScreen fields', (tester) async {
      final mockAuth = _MockResetAuthProvider()..simulateValidToken = true;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: mockAuth,
          child: LifeLinkApp(
            overrideInitialUri: Uri.parse('http://localhost:8080/#/reset-password?token=valid-token-value-1234567890123456'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Reset Password'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'New Password'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'Confirm New Password'), findsOneWidget);
    });
  });
}
