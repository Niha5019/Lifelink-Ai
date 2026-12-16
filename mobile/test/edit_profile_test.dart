import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class FakeAuthProvider extends AuthProvider {
  Map<String, dynamic>? _fakeUser;
  int updateCallCount = 0;
  Map<String, dynamic>? lastPayload;
  Completer<Map<String, dynamic>>? pendingCompleter;
  bool shouldSucceed = true;
  String failureMessage = 'Backend validation failed';

  FakeAuthProvider({
    required Map<String, dynamic> initialUser,
  }) : _fakeUser = Map<String, dynamic>.from(initialUser);

  @override
  Map<String, dynamic>? get user => _fakeUser;

  @override
  String get token => 'fake-jwt-token';

  @override
  bool get isAuthenticated => true;

  @override
  Future<void> autoDetectRealTimeGpsLocation() async {}

  @override
  Future<void> fetchCurrentUser() async {}

  @override
  void initSocket() {}

  @override
  Future<Map<String, dynamic>> updateUserProfileWithResult(Map<String, dynamic> body) async {
    updateCallCount += 1;
    lastPayload = Map<String, dynamic>.from(body);
    if (pendingCompleter != null) {
      return pendingCompleter!.future;
    }
    if (shouldSucceed) {
      _fakeUser = {
        ...?_fakeUser,
        'name': body['name'],
        'phone': body['phone'],
        'address': body['address'] ?? _fakeUser?['address'],
        'bloodGroup': body['bloodGroup'],
        'role': body['role'] ?? _fakeUser?['role'],
        'isAvailable': body['isAvailable'],
        'location': {
          'type': 'Point',
          'coordinates': body['coordinates'],
        },
      };
      notifyListeners();
      return {'success': true, 'message': 'Profile updated successfully.'};
    }
    return {'success': false, 'message': failureMessage};
  }
}

void main() {
  testWidgets('EditProfileScreen shows SAVE PROFILE with white text and saves profile',
      (WidgetTester tester) async {
    final fakeAuth = FakeAuthProvider(
      initialUser: {
        'id': 'donor-123',
        'name': 'Priya Donor',
        'email': 'priya@test.com',
        'phone': '9876543210',
        'address': 'Old Street 1',
        'bloodGroup': 'O+',
        'role': 'Donor',
        'isAvailable': true,
        'location': {
          'type': 'Point',
          'coordinates': [78.4983, 17.4399],
        },
      },
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: fakeAuth,
        child: const MaterialApp(
          home: EditProfileScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final saveLabelFinder = find.text('SAVE PROFILE');
    expect(saveLabelFinder, findsOneWidget);

    final Text saveTextWidget = tester.widget<Text>(saveLabelFinder);
    expect(saveTextWidget.style?.color, Colors.white);

    // Update Address field
    await tester.enterText(
      find.widgetWithText(TextField, 'Address'),
      'Banjara Hills Road 12',
    );
    await tester.pump();

    // Update Blood Group dropdown
    await tester.tap(find.text('O+').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('A+').last);
    await tester.pumpAndSettle();

    // Defer response to test loading state and duplicate-click prevention
    fakeAuth.pendingCompleter = Completer<Map<String, dynamic>>();

    await tester.ensureVisible(saveLabelFinder);
    await tester.tap(saveLabelFinder);
    await tester.pump();

    expect(find.text('SAVING...'), findsOneWidget);

    // Rapid second tap while saving should be ignored
    await tester.tap(find.text('SAVING...'));
    await tester.pump();
    expect(fakeAuth.updateCallCount, 1);

    // Complete save
    fakeAuth.pendingCompleter!.complete({
      'success': true,
      'message': 'Profile updated successfully.',
    });
    await tester.pumpAndSettle();

    expect(fakeAuth.lastPayload?['address'], 'Banjara Hills Road 12');
    expect(fakeAuth.lastPayload?['bloodGroup'], 'A+');
    expect(fakeAuth.lastPayload?['userId'], 'donor-123');
    expect(fakeAuth.lastPayload?['role'], 'DONOR');
    expect(find.text('Profile updated successfully.'), findsOneWidget);
  });

  testWidgets('EditProfileScreen shows backend error message when save fails',
      (WidgetTester tester) async {
    final fakeAuth = FakeAuthProvider(
      initialUser: {
        'id': 'user-456',
        'name': 'Rohan Requester',
        'email': 'rohan@test.com',
        'phone': '9123456789',
        'address': 'Madhapur',
        'bloodGroup': 'B+',
        'role': 'User',
        'isAvailable': false,
        'location': {
          'type': 'Point',
          'coordinates': [78.3915, 17.4483],
        },
      },
    )..shouldSucceed = false
     ..failureMessage = 'Invalid phone number provided.';

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: fakeAuth,
        child: const MaterialApp(
          home: EditProfileScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final saveLabelFinder = find.text('SAVE PROFILE');
    await tester.ensureVisible(saveLabelFinder);
    await tester.tap(saveLabelFinder);
    await tester.pumpAndSettle();

    expect(find.text('rohan@test.com • Request Blood User'), findsOneWidget);
    expect(find.text('Request Blood User'), findsOneWidget);
    expect(
      find.text('Unable to update profile. Please try again. (Invalid phone number provided.)'),
      findsOneWidget,
    );
  });

  testWidgets('EditProfileScreen allows switching Role between Request Blood User and Blood Donor ONLY',
      (WidgetTester tester) async {
    final fakeAuth = FakeAuthProvider(
      initialUser: {
        'id': 'donor-789',
        'name': 'Kavya RoleSwitch',
        'email': 'kavya@test.com',
        'phone': '9988776655',
        'address': 'Kukatpally',
        'bloodGroup': 'O-',
        'role': 'REQUEST_BLOOD_USER',
        'isAvailable': false,
        'location': {
          'type': 'Point',
          'coordinates': [78.4012, 17.4849],
        },
      },
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: fakeAuth,
        child: const MaterialApp(
          home: EditProfileScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('kavya@test.com • Request Blood User'), findsOneWidget);
    expect(find.text('Request Blood User'), findsOneWidget);
    expect(find.text('Available for Emergency Donation'), findsNothing);

    // Open Role dropdown: verify ONLY Request Blood User and Blood Donor exist (no Both option)
    final roleDropdownFinder = find.text('Request Blood User').last;
    await tester.ensureVisible(roleDropdownFinder);
    await tester.tap(roleDropdownFinder);
    await tester.pumpAndSettle();
    expect(find.textContaining('Both'), findsNothing);

    await tester.tap(find.text('Blood Donor').last);
    await tester.pumpAndSettle();

    // Emergency availability toggle should now be visible for Blood Donor
    expect(find.text('Available for Emergency Donation'), findsOneWidget);

    final saveFinder = find.text('SAVE PROFILE');
    await tester.ensureVisible(saveFinder);
    await tester.tap(saveFinder);
    await tester.pumpAndSettle();

    expect(fakeAuth.lastPayload?['role'], 'DONOR');
    expect(fakeAuth.role, 'DONOR');
    expect(fakeAuth.isDonor, isTrue);
    expect(fakeAuth.isUser, isFalse);
    expect(find.text('Profile updated successfully.'), findsOneWidget);
  });
}
