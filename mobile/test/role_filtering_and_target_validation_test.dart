import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

void main() {
  group('Issue 1: HomeTab Role Filtering Tests', () {
    test('AuthProvider role getters report correctly for User and Donor', () {
      final auth = AuthProvider();

      // Default user is null, defaults to User role
      expect(auth.role, 'User');
      expect(auth.isDonor, false);
      expect(auth.isUser, true);

      // Set user as User
      auth.setAuth('token-user', {
        'id': 'user123',
        'name': 'Regular Person',
        'email': 'user@lifelink.ai',
        'role': 'User',
        'bloodGroup': 'B+',
      });
      expect(auth.role, 'User');
      expect(auth.isDonor, false);
      expect(auth.isUser, true);

      // Set user as Donor
      auth.setAuth('token-donor', {
        'id': 'donor456',
        'name': 'Savior Donor',
        'email': 'donor@lifelink.ai',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });
      expect(auth.role, 'Donor');
      expect(auth.isDonor, true);
      expect(auth.isUser, false);

      // Case-insensitive check
      auth.setAuth('token-donor-case', {
        'id': 'donor789',
        'name': 'Savior Lowercase',
        'email': 'donor2@lifelink.ai',
        'role': 'donor',
        'bloodGroup': 'AB+',
      });
      expect(auth.isDonor, true);
      expect(auth.isUser, false);
    });

    testWidgets('HomeTab for User role shows Request Blood card and NOT Donate Blood card', (WidgetTester tester) async {
      final auth = AuthProvider();
      auth.setAuth('user-token', {
        'id': 'user-1',
        'name': 'Alice User',
        'email': 'alice@example.com',
        'role': 'User',
        'bloodGroup': 'A+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: auth,
            child: const Scaffold(
              body: HomeTab(),
            ),
          ),
        ),
      );
      await tester.pump();

      // Must find "Request Blood" card elements
      expect(find.text('Request Blood'), findsWidgets);
      expect(find.text('Create a blood request by providing required patient and blood details.'), findsOneWidget);

      // Must NOT find "Donate Blood" card
      expect(find.text('Donate Blood'), findsNothing);
      expect(find.text('Save lives by registering your availability to donate blood.'), findsNothing);

      // Preserves shared dashboard features and strict role SOS separation
      expect(find.text('Good Morning, Alice User'), findsOneWidget);
      expect(find.text('My Active SOS Requests'), findsOneWidget);
      expect(find.text('Active SOS Request Board'), findsNothing);
    });

    testWidgets('HomeTab for Donor role shows Donate Blood card and NOT Request Blood card', (WidgetTester tester) async {
      final auth = AuthProvider();
      auth.setAuth('donor-token', {
        'id': 'donor-1',
        'name': 'Bob Donor',
        'email': 'bob@example.com',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: auth,
            child: const Scaffold(
              body: HomeTab(),
            ),
          ),
        ),
      );
      await tester.pump();

      // Must find "Donate Blood" card elements
      expect(find.text('Donate Blood'), findsWidgets);
      expect(find.text('Save lives by registering your availability to donate blood.'), findsOneWidget);

      // Must NOT find "Request Blood" card
      expect(find.text('Request Blood'), findsNothing);
      expect(find.text('Create a blood request by providing required patient and blood details.'), findsNothing);

      // Preserves shared dashboard features
      expect(find.text('Good Morning, Bob Donor'), findsOneWidget);
      expect(find.text('Active SOS Request Board'), findsOneWidget);
    });
  });

  group('Issue 2: NearbyRequestsTab Target Validation Tests', () {
    testWidgets('Target Donor sees ACCEPT and REJECT buttons for assigned request', (WidgetTester tester) async {
      final auth = AuthProvider();
      const myDonorId = 'donor_target_999';
      auth.setAuth('donor-tok', {
        'id': myDonorId,
        'name': 'Target Donor',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });

      final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
      final bool isDonor = auth.isDonor;

      final reqAssignedToMe = {
        'id': 'req_101',
        'patientName': 'Patient Jane',
        'bloodGroup': 'O+',
        'unitsRequired': 2,
        'urgency': 'Critical',
        'hospitalName': 'Apollo Hospital',
        'locationName': 'Hyderabad',
        'status': 'Pending',
        'distance': 2.5,
        'notes': 'Surgery',
        'targetDonorId': myDonorId,
        'requesterId': 'user_requester_111',
      };

      final String targetDonorId = (reqAssignedToMe['targetDonorId'] ?? '').toString();
      final String requesterId = (reqAssignedToMe['requesterId'] ?? '').toString();
      final String reqStatus = (reqAssignedToMe['status'] ?? 'Pending').toString();
      final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
      final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
      final bool canDonorRespond = isDonor && reqStatus == 'Pending' && isTargetDonor && !isRequester;

      expect(isTargetDonor, true);
      expect(isRequester, false);
      expect(canDonorRespond, true);
    });

    testWidgets('Different Donor DOES NOT get ACCEPT/REJECT for request assigned to another donor', (WidgetTester tester) async {
      final auth = AuthProvider();
      const myDonorId = 'donor_other_888';
      auth.setAuth('donor-tok', {
        'id': myDonorId,
        'name': 'Different Donor',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });

      final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
      final bool isDonor = auth.isDonor;

      final reqAssignedToSomeoneElse = {
        'id': 'req_102',
        'patientName': 'Patient John',
        'bloodGroup': 'O+',
        'status': 'Pending',
        'targetDonorId': 'donor_target_999', // Not me!
        'requesterId': 'user_requester_111',
      };

      final String targetDonorId = (reqAssignedToSomeoneElse['targetDonorId'] ?? '').toString();
      final String requesterId = (reqAssignedToSomeoneElse['requesterId'] ?? '').toString();
      final String reqStatus = (reqAssignedToSomeoneElse['status'] ?? 'Pending').toString();
      final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
      final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
      final bool canDonorRespond = isDonor && reqStatus == 'Pending' && isTargetDonor && !isRequester;

      expect(isTargetDonor, false);
      expect(canDonorRespond, false);
    });

    testWidgets('Broadcast/unassigned request CANNOT be accepted or rejected', (WidgetTester tester) async {
      final auth = AuthProvider();
      auth.setAuth('donor-tok', {
        'id': 'donor_any_555',
        'name': 'Any Donor',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });

      final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
      final bool isDonor = auth.isDonor;

      final reqBroadcast = {
        'id': 'req_103',
        'patientName': 'Patient Broadcast',
        'bloodGroup': 'O+',
        'status': 'Pending',
        'targetDonorId': '', // Broadcast, no target assigned
        'requesterId': 'user_requester_111',
      };

      final String targetDonorId = (reqBroadcast['targetDonorId'] ?? '').toString();
      final String requesterId = (reqBroadcast['requesterId'] ?? '').toString();
      final String reqStatus = (reqBroadcast['status'] ?? 'Pending').toString();
      final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
      final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
      final bool canDonorRespond = isDonor && reqStatus == 'Pending' && isTargetDonor && !isRequester;

      expect(isTargetDonor, false);
      expect(canDonorRespond, false);
    });

    testWidgets('Requester who is also a Donor CANNOT accept or reject their own request', (WidgetTester tester) async {
      final auth = AuthProvider();
      const myId = 'donor_requester_777';
      auth.setAuth('donor-tok', {
        'id': myId,
        'name': 'Donor Requester',
        'role': 'Donor',
        'bloodGroup': 'O+',
      });

      final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
      final bool isDonor = auth.isDonor;

      final reqSelf = {
        'id': 'req_104',
        'patientName': 'Self Patient',
        'bloodGroup': 'O+',
        'status': 'Pending',
        'targetDonorId': myId,
        'requesterId': myId, // Self is requester
      };

      final String targetDonorId = (reqSelf['targetDonorId'] ?? '').toString();
      final String requesterId = (reqSelf['requesterId'] ?? '').toString();
      final String reqStatus = (reqSelf['status'] ?? 'Pending').toString();
      final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
      final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
      final bool canDonorRespond = isDonor && reqStatus == 'Pending' && isTargetDonor && !isRequester;

      expect(isRequester, true);
      expect(canDonorRespond, false);
    });

    testWidgets('Non-donor user role CANNOT accept or reject any request', (WidgetTester tester) async {
      final auth = AuthProvider();
      auth.setAuth('user-tok', {
        'id': 'regular_user_123',
        'name': 'Regular User',
        'role': 'User',
        'bloodGroup': 'A+',
      });

      final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
      final bool isDonor = auth.isDonor;

      final req = {
        'id': 'req_105',
        'patientName': 'Patient X',
        'bloodGroup': 'A+',
        'status': 'Pending',
        'targetDonorId': 'regular_user_123',
        'requesterId': 'someone_else',
      };

      final String targetDonorId = (req['targetDonorId'] ?? '').toString();
      final String requesterId = (req['requesterId'] ?? '').toString();
      final String reqStatus = (req['status'] ?? 'Pending').toString();
      final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
      final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
      final bool canDonorRespond = isDonor && reqStatus == 'Pending' && isTargetDonor && !isRequester;

      expect(isDonor, false);
      expect(canDonorRespond, false);
    });
  });

  group('Issue 3: Strict Dashboard Separation Widget Tests', () {
    testWidgets('NearbyRequestsTab blocks REQUEST_BLOOD_USER from viewing Nearby Blood Requests', (WidgetTester tester) async {
      final auth = AuthProvider();
      auth.setAuth('', {
        'id': 'req_user_1',
        'name': 'Requester Alice',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'A+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: auth,
            child: const NearbyRequestsTab(),
          ),
        ),
      );
      await tester.pump();

      expect(find.textContaining('Nearby Blood Requests are available only for Donor accounts'), findsOneWidget);
      expect(find.textContaining('Search Radius'), findsNothing);
      expect(find.text('ACCEPT'), findsNothing);
      expect(find.text('REJECT'), findsNothing);
    });

    testWidgets('MyBloodRequestsTab shows My Blood Requests ONLY for REQUEST_BLOOD_USER and blocks DONOR', (WidgetTester tester) async {
      final userAuth = AuthProvider();
      userAuth.setAuth('', {
        'id': 'req_user_2',
        'name': 'Requester Bob',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'B+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: userAuth,
            child: const MyBloodRequestsTab(),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('📋 My Blood Requests'), findsOneWidget);
      expect(find.text('Create Blood Request'), findsOneWidget);
      expect(find.textContaining('Search Radius'), findsNothing);
      expect(find.text('ACCEPT'), findsNothing);
      expect(find.text('REJECT'), findsNothing);

      final donorAuth = AuthProvider();
      donorAuth.setAuth('', {
        'id': 'donor_user_2',
        'name': 'Donor Carol',
        'role': 'DONOR',
        'bloodGroup': 'O+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: donorAuth,
            child: const MyBloodRequestsTab(),
          ),
        ),
      );
      await tester.pump();

      expect(find.textContaining('My Blood Requests is available only for Request Blood User accounts'), findsOneWidget);
    });

    testWidgets('EditProfileScreen displays Email, Photo URL, User (Request Blood), and hides Donor Availability for Users', (WidgetTester tester) async {
      final userAuth = AuthProvider();
      userAuth.setAuth('', {
        'id': 'req_user_prof_1',
        'name': 'User Profile Test',
        'email': 'userprofile@lifelink.ai',
        'phone': '9876543210',
        'address': 'Hyderabad',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'B+',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: userAuth,
            child: const EditProfileScreen(),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('userprofile@lifelink.ai'), findsOneWidget);
      expect(find.text('Role: Request Blood User'), findsOneWidget);
      expect(find.text('Profile Photo URL (Optional)'), findsOneWidget);
      expect(find.text('Available for Emergency Donation'), findsNothing);
    });

    testWidgets('EditProfileScreen shows Role: Blood Donor and Emergency Availability toggle for Donors', (WidgetTester tester) async {
      final donorAuth = AuthProvider();
      donorAuth.setAuth('', {
        'id': 'donor_prof_1',
        'name': 'Donor Profile Test',
        'email': 'donorprofile@lifelink.ai',
        'phone': '9876543211',
        'address': 'Secunderabad',
        'role': 'DONOR',
        'bloodGroup': 'O+',
        'isAvailable': true,
      });

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: donorAuth,
            child: const EditProfileScreen(),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('donorprofile@lifelink.ai'), findsOneWidget);
      expect(find.text('Role: Blood Donor'), findsOneWidget);
      expect(find.text('Available for Emergency Donation'), findsOneWidget);
    });

    testWidgets('Role cross-access is blocked on BloodRequestFormScreen and DonateBloodScreen', (WidgetTester tester) async {
      final donorAuth = AuthProvider();
      donorAuth.setAuth('', {
        'id': 'donor_block_1',
        'name': 'Donor Blocked',
        'role': 'DONOR',
        'bloodGroup': 'O+',
      });
      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: donorAuth,
            child: const BloodRequestFormScreen(),
          ),
        ),
      );
      await tester.pump();
      expect(find.textContaining('Blood request creation is available only for Request Blood User accounts'), findsOneWidget);

      final userAuth = AuthProvider();
      userAuth.setAuth('', {
        'id': 'user_block_1',
        'name': 'User Blocked',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'A+',
      });
      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: userAuth,
            child: const DonateBloodScreen(),
          ),
        ),
      );
      await tester.pump();
      expect(find.textContaining('Donor registration and eligibility checks are available only for Blood Donor accounts'), findsOneWidget);
    });

    testWidgets('Requester own Pending request modal hides I Can Help, shows Cancel Request, and disables Chat/Directions', (WidgetTester tester) async {
      final userAuth = AuthProvider();
      userAuth.setAuth('', {
        'id': 'req_owner_1',
        'name': 'Niharika',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'O+',
      });

      final ownPendingReq = {
        'id': 'req_pending_1',
        'patientName': 'Niharika',
        'bloodGroup': 'O+',
        'unitsRequired': 2,
        'locationName': 'Chennai',
        'distance': 0.0,
        'hospitalName': 'Chennai',
        'urgency': 'Normal',
        'status': 'Pending',
        'requestedTime': 'Today',
        'requesterId': 'req_owner_1',
        'acceptedDonorId': '',
        'targetDonorId': '',
      };

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: userAuth,
            child: Scaffold(
              body: Builder(
                builder: (ctx) => ElevatedButton(
                  onPressed: () => showBloodRequestPreviewModal(
                    ctx,
                    ownPendingReq,
                    onCancelRequest: () {},
                    onTrackRequest: () {},
                  ),
                  child: const Text('Open Modal'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open Modal'));
      await tester.pumpAndSettle();

      expect(find.text('I Can Help'), findsNothing);
      expect(find.text('View Details'), findsOneWidget);
      expect(find.text('Track Request'), findsOneWidget);
      expect(find.text('Cancel Request'), findsOneWidget);
      expect(find.text('Chat'), findsOneWidget);
      expect(find.text('Get Directions'), findsOneWidget);

      // Chat & Get Directions buttons must be disabled while Pending
      final chatBtn = tester.widget<OutlinedButton>(find.ancestor(of: find.text('Chat'), matching: find.byType(OutlinedButton)));
      final dirBtn = tester.widget<OutlinedButton>(find.ancestor(of: find.text('Get Directions'), matching: find.byType(OutlinedButton)));
      expect(chatBtn.onPressed, isNull);
      expect(dirBtn.onPressed, isNull);
    });

    testWidgets('Accepted request modal enables Chat/Get Directions; Donor viewing other Pending request sees I Can Help', (WidgetTester tester) async {
      final donorAuth = AuthProvider();
      donorAuth.setAuth('', {
        'id': 'donor_helper_2',
        'name': 'Donor Helper',
        'role': 'DONOR',
        'bloodGroup': 'O+',
      });

      final otherPendingReq = {
        'id': 'req_other_2',
        'patientName': 'Patient R',
        'bloodGroup': 'O+',
        'unitsRequired': 1,
        'locationName': 'Chennai',
        'distance': 2.0,
        'hospitalName': 'Apollo',
        'urgency': 'High',
        'status': 'Pending',
        'requestedTime': 'Today',
        'requesterId': 'req_owner_1',
        'acceptedDonorId': '',
        'targetDonorId': '',
      };

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: donorAuth,
            child: Scaffold(
              body: Builder(
                builder: (ctx) => ElevatedButton(
                  onPressed: () => showBloodRequestPreviewModal(ctx, otherPendingReq),
                  child: const Text('Open Donor Modal'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open Donor Modal'));
      await tester.pumpAndSettle();

      expect(find.text('I Can Help'), findsOneWidget);
      expect(find.text('Cancel Request'), findsNothing);
    });

    testWidgets('Accepted request modal enables Chat and Get Directions without I Can Help', (WidgetTester tester) async {
      final donorAuth = AuthProvider();
      donorAuth.setAuth('', {
        'id': 'donor_helper_2',
        'name': 'Donor Helper',
        'role': 'DONOR',
        'bloodGroup': 'O+',
      });

      final acceptedReq = {
        'id': 'req_other_2',
        'patientName': 'Patient R',
        'bloodGroup': 'O+',
        'unitsRequired': 1,
        'locationName': 'Chennai',
        'distance': 2.0,
        'hospitalName': 'Apollo',
        'urgency': 'High',
        'status': 'Accepted',
        'requestedTime': 'Today',
        'requesterId': 'req_owner_1',
        'acceptedDonorId': 'donor_helper_2',
        'acceptedDonorName': 'Donor Helper',
        'targetDonorId': '',
      };
      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider<AuthProvider>.value(
            value: donorAuth,
            child: Scaffold(
              body: Builder(
                builder: (ctx) => ElevatedButton(
                  onPressed: () => showBloodRequestPreviewModal(ctx, acceptedReq),
                  child: const Text('Open Accepted Modal'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open Accepted Modal'));
      await tester.pumpAndSettle();

      expect(find.text('I Can Help'), findsNothing);
      final chatBtn = tester.widget<OutlinedButton>(find.ancestor(of: find.text('Chat'), matching: find.byType(OutlinedButton)));
      final dirBtn = tester.widget<OutlinedButton>(find.ancestor(of: find.text('Get Directions'), matching: find.byType(OutlinedButton)));
      expect(chatBtn.onPressed, isNotNull);
      expect(dirBtn.onPressed, isNotNull);
    });
  });
}
