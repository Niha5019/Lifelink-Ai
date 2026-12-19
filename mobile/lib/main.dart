import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;
import 'package:url_launcher/url_launcher.dart';
import 'dart:math' as math;
import 'session_storage.dart';
import 'web_geo.dart';

String formatDdMmYyyy(dynamic raw) {
  if (raw == null) return 'Not available';
  final s = raw.toString().trim();
  if (s.isEmpty) return 'Not available';
  final parsed = DateTime.tryParse(s);
  if (parsed == null) return s;
  final utc = parsed.toUtc();
  final dd = utc.day.toString().padLeft(2, '0');
  final mm = utc.month.toString().padLeft(2, '0');
  final yyyy = utc.year.toString();
  return '$dd/$mm/$yyyy';
}

String formatConfirmDateTime(dynamic raw) {
  if (raw == null) return '';
  final s = raw.toString().trim();
  if (s.isEmpty) return '';
  final parsed = DateTime.tryParse(s);
  if (parsed == null) return s;
  final local = parsed.toLocal();
  final dd = local.day.toString().padLeft(2, '0');
  final mm = local.month.toString().padLeft(2, '0');
  final yyyy = local.year.toString();
  final hh = local.hour.toString().padLeft(2, '0');
  final min = local.minute.toString().padLeft(2, '0');
  return '$dd/$mm/$yyyy $hh:$min';
}

Widget buildDonorConfirmationStatsCard({
  required int confirmedCount,
  required int pendingCount,
  required Map<String, dynamic>? eligibility,
}) {
  final nextDateRaw = eligibility?['nextEligibleDateFormatted']?.toString() ??
      formatDdMmYyyy(eligibility?['nextEligibleDate']);
  final bool isCooldownComplete = eligibility?['isCooldownComplete'] != false;
  final bool hasRecordedDonation =
      confirmedCount > 0 || (eligibility?['lastDonationDate'] != null);
  final String nextEligibleText = !hasRecordedDonation
      ? 'Eligible Now'
      : (nextDateRaw.isNotEmpty && nextDateRaw != 'Not available'
          ? nextDateRaw
          : (isCooldownComplete ? 'Eligible Now' : 'Pending'));

  Widget metricBox(String label, String value, Color accent) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: const Color(0xFF0A0C10),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: accent.withOpacity(0.35)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: accent, fontSize: 15, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 3),
            Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10),
            ),
          ],
        ),
      ),
    );
  }

  return Container(
    width: double.infinity,
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: const Color(0xFF0F172A),
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: Colors.white.withOpacity(0.08)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Patient Donation Confirmations',
          style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            metricBox('Patient Confirmed', '$confirmedCount', const Color(0xFF10B981)),
            const SizedBox(width: 8),
            metricBox('Pending Confirmation', '$pendingCount', const Color(0xFFF59E0B)),
            const SizedBox(width: 8),
            metricBox('Next Eligible Date', nextEligibleText, const Color(0xFF38BDF8)),
          ],
        ),
      ],
    ),
  );
}

Widget buildDonorEligibilitySummaryCard({
  required Map<String, dynamic>? eligibility,
  VoidCallback? onViewHistory,
  bool compact = false,
}) {
  final bool isCooldownComplete = eligibility?['isCooldownComplete'] != false;
  final bool pendingScreening = eligibility?['pendingMedicalScreening'] == true;
  final bool isEligible = eligibility?['isEligible'] == true;
  final int daysRemaining = (eligibility?['daysRemaining'] as num?)?.toInt() ?? 0;

  final String? lastRaw = eligibility?['lastDonationDateFormatted']?.toString() ??
      (eligibility?['lastDonationDate'] != null ? formatDdMmYyyy(eligibility!['lastDonationDate']) : null);
  final String lastDateDisplay = (lastRaw != null && lastRaw.isNotEmpty && lastRaw != 'Not available')
      ? lastRaw
      : 'No completed donation recorded';

  final String? nextRaw = eligibility?['nextEligibleDateFormatted']?.toString() ??
      (eligibility?['nextEligibleDate'] != null ? formatDdMmYyyy(eligibility!['nextEligibleDate']) : null);
  final String nextDateDisplay = (nextRaw != null && nextRaw.isNotEmpty && nextRaw != 'Not available')
      ? nextRaw
      : 'Not applicable yet';

  final String remainingDisplay = !isCooldownComplete && daysRemaining > 0
      ? '$daysRemaining day(s)'
      : (lastDateDisplay == 'No completed donation recorded' ? 'N/A' : '0 days');

  final String statusLabel = eligibility?['statusLabel']?.toString() ??
      (!isCooldownComplete
          ? 'Cooldown Active'
          : (pendingScreening
              ? 'Donation interval completed – pending medical screening'
              : (isEligible ? 'Eligible to Donate' : 'Unavailable')));

  final Color badgeColor = !isCooldownComplete
      ? const Color(0xFFEF4444)
      : (pendingScreening
          ? const Color(0xFFF59E0B)
          : (isEligible ? const Color(0xFF10B981) : Colors.grey));

  final String cooldownBannerText = eligibility?['cooldownMessage']?.toString() ??
      'You have recently donated blood. Your next donation eligibility date is $nextDateDisplay. Please wait until your cooldown period is completed.';
  final String countdownText = eligibility?['countdownMessage']?.toString() ??
      'You can donate again in $daysRemaining days.';

  return Card(
    elevation: 4,
    color: const Color(0xFF121620),
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: BorderSide(color: badgeColor.withOpacity(0.35), width: 1),
    ),
    child: Padding(
      padding: EdgeInsets.all(compact ? 14.0 : 18.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.health_and_safety, color: badgeColor, size: 22),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Donation Eligibility & Cooldown',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Colors.white),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: badgeColor.withOpacity(0.18),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: badgeColor.withOpacity(0.5)),
                ),
                child: Text(
                  !isCooldownComplete
                      ? 'Cooldown Active'
                      : (pendingScreening ? 'Medical Screening' : (isEligible ? 'Eligible' : 'Paused')),
                  style: TextStyle(color: badgeColor, fontSize: 11, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('Last Donation Date', style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12)),
              Text(lastDateDisplay, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 12)),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('Next Eligible Donation Date', style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12)),
              Text(nextDateDisplay, style: TextStyle(color: !isCooldownComplete ? const Color(0xFFFCA5A5) : Colors.white, fontWeight: FontWeight.w600, fontSize: 12)),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('Remaining Days', style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12)),
              Text(remainingDisplay, style: TextStyle(color: !isCooldownComplete ? const Color(0xFFFBBF24) : const Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 12)),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('Donation Eligibility Status', style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12)),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  statusLabel,
                  textAlign: TextAlign.right,
                  style: TextStyle(color: badgeColor, fontWeight: FontWeight.bold, fontSize: 12),
                ),
              ),
            ],
          ),
          if (!isCooldownComplete && daysRemaining > 0) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFEF4444).withOpacity(0.12),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFEF4444).withOpacity(0.4)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    cooldownBannerText,
                    style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    countdownText,
                    style: const TextStyle(color: Color(0xFFFDE68A), fontSize: 12, fontWeight: FontWeight.bold),
                  ),
                ],
              ),
            ),
          ] else if (pendingScreening) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFF59E0B).withOpacity(0.12),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFF59E0B).withOpacity(0.4)),
              ),
              child: const Text(
                'Donation interval completed – pending medical screening by qualified blood-centre staff.',
                style: TextStyle(color: Color(0xFFFDE68A), fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ),
          ],
          if (onViewHistory != null) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF10B981),
                  side: BorderSide(color: const Color(0xFF10B981).withOpacity(0.5)),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: onViewHistory,
                icon: const Icon(Icons.history, size: 18),
                label: const Text('View Donation History & Eligibility'),
              ),
            ),
          ],
        ],
      ),
    ),
  );
}

void main() {
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => AuthProvider()),
      ],
      child: const LifeLinkApp(),
    ),
  );
}

bool isPasswordResetUri(Uri uri) {
  final directReset = uri.queryParameters['resetToken'];
  if (directReset != null && directReset.trim().isNotEmpty) {
    return true;
  }
  final hostLower = uri.host.trim().toLowerCase();
  if (uri.path.contains('reset-password') || hostLower == 'reset-password') {
    return true;
  }
  final frag = uri.fragment.trim();
  if (frag.isNotEmpty) {
    final normalized = frag.startsWith('/') ? frag : '/$frag';
    final parsedFrag = Uri.tryParse('https://lifelink.local$normalized');
    if (parsedFrag != null &&
        (parsedFrag.path.contains('reset-password') ||
            parsedFrag.queryParameters.containsKey('resetToken'))) {
      return true;
    }
  }
  return false;
}

String? extractPasswordResetToken(Uri uri) {
  final directReset = uri.queryParameters['resetToken'];
  if (directReset != null && directReset.trim().isNotEmpty) {
    return directReset.trim();
  }
  final hostLower = uri.host.trim().toLowerCase();
  if (uri.path.contains('reset-password') || hostLower == 'reset-password') {
    final pathToken = uri.queryParameters['token'];
    if (pathToken != null && pathToken.trim().isNotEmpty) {
      return pathToken.trim();
    }
  }
  final frag = uri.fragment.trim();
  if (frag.isNotEmpty) {
    final normalized = frag.startsWith('/') ? frag : '/$frag';
    final parsedFrag = Uri.tryParse('https://lifelink.local$normalized');
    if (parsedFrag != null && parsedFrag.path.contains('reset-password')) {
      final fragToken = parsedFrag.queryParameters['token'] ?? parsedFrag.queryParameters['resetToken'];
      if (fragToken != null && fragToken.trim().isNotEmpty) {
        return fragToken.trim();
      }
    }
  }
  return null;
}

String? validatePasswordStrengthMessage(String password) {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  if (!RegExp(r'[A-Z]').hasMatch(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!RegExp(r'[a-z]').hasMatch(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!RegExp(r'[0-9]').hasMatch(password)) {
    return 'Password must include at least one number.';
  }
  if (!RegExp(r'[^A-Za-z0-9]').hasMatch(password)) {
    return r'Password must include at least one special character (e.g., !@#$%).';
  }
  return null;
}

class LifeLinkApp extends StatefulWidget {
  final Uri? overrideInitialUri;
  const LifeLinkApp({super.key, this.overrideInitialUri});

  @override
  State<LifeLinkApp> createState() => _LifeLinkAppState();
}

class _LifeLinkAppState extends State<LifeLinkApp> with WidgetsBindingObserver {
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  bool _pendingResetRoute = false;
  String _pendingResetToken = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  String? _extractTokenFromRouteString(String rawRoute) {
    final trimmed = rawRoute.trim();
    if (trimmed.isEmpty) return null;
    final directUri = Uri.tryParse(trimmed);
    if (directUri != null && (directUri.hasScheme || trimmed.startsWith('/'))) {
      final t = extractPasswordResetToken(directUri);
      if (t != null) return t;
    }
    final normalized = trimmed.startsWith('/') ? trimmed : '/$trimmed';
    final parsed = Uri.tryParse('https://lifelink.local$normalized');
    return parsed != null ? extractPasswordResetToken(parsed) : null;
  }

  bool _isResetRouteString(String rawRoute) {
    final trimmed = rawRoute.trim();
    if (trimmed.isEmpty) return false;
    final directUri = Uri.tryParse(trimmed);
    if (directUri != null && isPasswordResetUri(directUri)) return true;
    return trimmed.contains('reset-password') || trimmed.contains('resetToken=');
  }

  void _openResetScreenOrQueue(String token) {
    final nav = _navigatorKey.currentState;
    if (nav != null) {
      nav.pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => ResetPasswordScreen(token: token)),
        (route) => false,
      );
      return;
    }
    setState(() {
      _pendingResetRoute = true;
      _pendingResetToken = token;
    });
  }

  @override
  Future<bool> didPushRouteInformation(RouteInformation routeInformation) async {
    final raw = routeInformation.uri.toString();
    final token = extractPasswordResetToken(routeInformation.uri) ?? _extractTokenFromRouteString(raw);
    if (token != null || isPasswordResetUri(routeInformation.uri) || _isResetRouteString(raw)) {
      _openResetScreenOrQueue(token ?? '');
      return true;
    }
    return false;
  }

  @override
  Future<bool> didPushRoute(String route) async {
    final token = _extractTokenFromRouteString(route);
    if (token != null || _isResetRouteString(route)) {
      _openResetScreenOrQueue(token ?? '');
      return true;
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final initialUri = widget.overrideInitialUri ?? Uri.base;
    final bool hasInitialResetRoute = _pendingResetRoute || isPasswordResetUri(initialUri);
    final String initialResetToken = _pendingResetRoute
        ? _pendingResetToken
        : (extractPasswordResetToken(initialUri) ?? '');
    return MaterialApp(
      navigatorKey: _navigatorKey,
      title: 'LifeLink AI',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        primaryColor: const Color(0xFFFF3E3E),
        scaffoldBackgroundColor: const Color(0xFF0A0C10),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFFFF3E3E),
          secondary: Color(0xFF00D2FF),
          surface: Color(0xFF121620),
        ),
      ),
      onGenerateRoute: (settings) {
        final rawName = (settings.name ?? '').trim();
        if (_isResetRouteString(rawName)) {
          final token = _extractTokenFromRouteString(rawName);
          return MaterialPageRoute(
            settings: settings,
            builder: (_) => ResetPasswordScreen(token: token ?? ''),
          );
        }
        return null;
      },
      onUnknownRoute: (settings) {
        final rawName = (settings.name ?? '').trim();
        if (_isResetRouteString(rawName)) {
          final token = _extractTokenFromRouteString(rawName);
          return MaterialPageRoute(
            settings: settings,
            builder: (_) => ResetPasswordScreen(token: token ?? ''),
          );
        }
        return MaterialPageRoute(
          settings: settings,
          builder: (_) => const SplashScreen(),
        );
      },
      home: hasInitialResetRoute
          ? ResetPasswordScreen(token: initialResetToken)
          : const SplashScreen(),
    );
  }
}

// Professional Modern Healthcare Starting / Splash Screen
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with SingleTickerProviderStateMixin {
  late AnimationController _animationController;
  late Animation<double> _fadeAnimation;
  late Animation<double> _scaleAnimation;

  @override
  void initState() {
    super.initState();
    _animationController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1200),
    );

    _fadeAnimation = Tween<double>(begin: 0.0, end: 1.0).animate(
      CurvedAnimation(parent: _animationController, curve: Curves.easeInOut),
    );

    _scaleAnimation = Tween<double>(begin: 0.85, end: 1.0).animate(
      CurvedAnimation(parent: _animationController, curve: Curves.easeOutCubic),
    );

    _animationController.forward();

    // Short duration before navigating smoothly to the existing WelcomeScreen or restored dashboard
    Timer(const Duration(milliseconds: 2600), () {
      if (mounted) {
        final auth = Provider.of<AuthProvider>(context, listen: false);
        Navigator.of(context).pushReplacement(
          PageRouteBuilder(
            transitionDuration: const Duration(milliseconds: 500),
            pageBuilder: (context, animation, secondaryAnimation) =>
                auth.isAuthenticated ? const AuthWrapper() : const WelcomeScreen(),
            transitionsBuilder: (context, animation, secondaryAnimation, child) {
              return FadeTransition(opacity: animation, child: child);
            },
          ),
        );
      }
    });
  }

  @override
  void dispose() {
    _animationController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: Stack(
        children: [
          // Soft ambient background gradients
          Positioned(
            top: -120,
            right: -100,
            child: Container(
              width: 320,
              height: 320,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    const Color(0xFFFF3E3E).withOpacity(0.08),
                    Colors.white.withOpacity(0),
                  ],
                ),
              ),
            ),
          ),
          Positioned(
            bottom: -100,
            left: -100,
            child: Container(
              width: 300,
              height: 300,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    const Color(0xFF2563EB).withOpacity(0.08),
                    Colors.white.withOpacity(0),
                  ],
                ),
              ),
            ),
          ),
          // Centered Content
          SafeArea(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 24.0),
                child: FadeTransition(
                  opacity: _fadeAnimation,
                  child: ScaleTransition(
                    scale: _scaleAnimation,
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        // Official LifeLink AI Logo on Plain White Background (No Circular Border)
                        Container(
                          width: 175,
                          height: 175,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(22),
                            color: Colors.white,
                            boxShadow: [
                              BoxShadow(
                                color: const Color(0xFF0F172A).withOpacity(0.08),
                                blurRadius: 24,
                                spreadRadius: 2,
                                offset: const Offset(0, 8),
                              ),
                            ],
                          ),
                          padding: const EdgeInsets.all(10.0),
                          child: const OfficialLifeLinkLogo(size: 155, padding: 0, borderRadius: 12),
                        ),
                        const SizedBox(height: 36),
                        // App Name: LifeLink AI
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            RichText(
                              text: const TextSpan(
                                children: [
                                  TextSpan(
                                    text: 'Life',
                                    style: TextStyle(
                                      fontSize: 40,
                                      fontWeight: FontWeight.w900,
                                      color: Color(0xFF0F172A), // Deep Blue Slate
                                      letterSpacing: -0.5,
                                    ),
                                  ),
                                  TextSpan(
                                    text: 'Link',
                                    style: TextStyle(
                                      fontSize: 40,
                                      fontWeight: FontWeight.w900,
                                      color: Color(0xFFFF3E3E), // Medical Red
                                      letterSpacing: -0.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 12),
                            // Small modern blue rounded "AI" badge
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                gradient: const LinearGradient(
                                  colors: [Color(0xFF3B82F6), Color(0xFF1D4ED8)],
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                ),
                                borderRadius: BorderRadius.circular(10),
                                boxShadow: [
                                  BoxShadow(
                                    color: const Color(0xFF2563EB).withOpacity(0.3),
                                    blurRadius: 10,
                                    offset: const Offset(0, 3),
                                  ),
                                ],
                              ),
                              child: const Text(
                                'AI',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                  color: Colors.white,
                                  letterSpacing: 1.2,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        // Subtitle Tagline
                        const Text(
                          'Connecting Lives. Saving Lives.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFF64748B),
                            letterSpacing: 0.4,
                          ),
                        ),
                        const SizedBox(height: 52),
                        // Soft subtle loading bar
                        SizedBox(
                          width: 50,
                          height: 3,
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(2),
                            child: const LinearProgressIndicator(
                              backgroundColor: Color(0xFFF1F5F9),
                              valueColor: AlwaysStoppedAnimation<Color>(Color(0xFFFF3E3E)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Shared official LifeLink AI PNG logo widget on a plain white background (no circular border).
class OfficialLifeLinkLogo extends StatelessWidget {
  final double size;
  final double padding;
  final double borderRadius;

  const OfficialLifeLinkLogo({
    super.key,
    this.size = 48,
    this.padding = 4,
    this.borderRadius = 10,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(padding),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(borderRadius),
      ),
      child: Image.asset(
        'assets/images/lifelink_logo.png',
        fit: BoxFit.contain,
        errorBuilder: (context, error, stackTrace) {
          return const CustomSplashLogo();
        },
      ),
    );
  }
}

// Vector fallback logo icon (shown only if asset missing)
class CustomSplashLogo extends StatelessWidget {
  const CustomSplashLogo({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 140,
      height: 140,
      decoration: const BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white,
      ),
      child: Center(
        child: Stack(
          alignment: Alignment.center,
          children: [
            Icon(
              Icons.favorite,
              size: 90,
              color: const Color(0xFFFF3E3E).withOpacity(0.95),
            ),
            Positioned(
              bottom: 20,
              child: Container(
                padding: const EdgeInsets.all(6),
                decoration: const BoxDecoration(
                  color: Color(0xFF2563EB),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.add,
                  size: 20,
                  color: Colors.white,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}



// Modern Welcome / Splash Screen
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 32.0, vertical: 40.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Spacer(),
              // Official LifeLink AI Logo
              const Center(
                child: OfficialLifeLinkLogo(size: 145, padding: 8, borderRadius: 18),
              ),
              const SizedBox(height: 24),
              const Text(
                'LifeLink AI',
                style: TextStyle(
                  fontSize: 42,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF1E293B), // Dark Blue/Slate
                  letterSpacing: 1.2,
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Connecting Lives Through Blood',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 16,
                  color: Color(0xFF64748B), // Slate Secondary
                  fontWeight: FontWeight.w500,
                ),
              ),
              const Spacer(),
              // Rounded "Get Started" Button
              SizedBox(
                width: double.infinity,
                height: 56,
                child: ElevatedButton(
                  onPressed: () {
                    Navigator.of(context).pushReplacement(
                      MaterialPageRoute(builder: (_) => const AuthWrapper()),
                    );
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFFF3E3E),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(28),
                    ),
                    elevation: 4,
                  ),
                  child: const Text(
                    'Get Started',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// Global Auth & App State Provider
class AuthProvider with ChangeNotifier {
  static const String _configuredApiHost = String.fromEnvironment('API_HOST', defaultValue: '');
  String _token = '';
  Map<String, dynamic>? _user;
  late String _apiBaseUrl;
  
  AuthProvider() {
    if (kIsWeb) {
      final host = Uri.base.host.isNotEmpty ? Uri.base.host : 'localhost';
      _apiBaseUrl = 'http://$host:5000/api';
    } else if (_configuredApiHost.isNotEmpty) {
      _apiBaseUrl = 'http://$_configuredApiHost:5000/api';
    } else if (defaultTargetPlatform == TargetPlatform.android) {
      _apiBaseUrl = 'http://10.0.2.2:5000/api';
    } else {
      _apiBaseUrl = 'http://localhost:5000/api';
    }
    final savedSession = loadStoredAuthSession();
    if (savedSession != null &&
        savedSession['token'] is String &&
        savedSession['user'] is Map) {
      _token = savedSession['token'] as String;
      _user = Map<String, dynamic>.from(savedSession['user'] as Map);
      _syncCoordsFromUser(_user);
      fetchCurrentUser();
      initSocket();
    }
    if (!_hasValidStoredCoordinates(_user)) {
      autoDetectRealTimeGpsLocation();
    }
  }

  bool _hasValidStoredCoordinates(Map<String, dynamic>? user) {
    final loc = user?['location'];
    if (loc is Map) {
      final coords = loc['coordinates'];
      if (coords is List && coords.length == 2) {
        final lon = coords[0] is num ? (coords[0] as num).toDouble() : double.tryParse(coords[0].toString());
        final lat = coords[1] is num ? (coords[1] as num).toDouble() : double.tryParse(coords[1].toString());
        if (lat != null && lon != null && (lat != 0.0 || lon != 0.0)) {
          return true;
        }
      }
    }
    return false;
  }

  void _syncCoordsFromUser(Map<String, dynamic>? user) {
    final loc = user?['location'];
    if (loc is Map) {
      final coords = loc['coordinates'];
      if (coords is List && coords.length == 2) {
        final lon = coords[0] is num ? (coords[0] as num).toDouble() : double.tryParse(coords[0].toString());
        final lat = coords[1] is num ? (coords[1] as num).toDouble() : double.tryParse(coords[1].toString());
        if (lat != null && lon != null && (lat != 0.0 || lon != 0.0)) {
          _userLat = lat;
          _userLon = lon;
        }
      }
    }
    final addr = (user?['address'] ?? '').toString().trim();
    if (addr.isNotEmpty) {
      _userAddress = addr;
    }
    final userRoleStr = (user?['role'] ?? '').toString().trim().toUpperCase();
    isSharingLiveLocation = (userRoleStr == 'DONOR' || userRoleStr == 'BLOOD DONOR') && user?['locationConsent'] == true;
  }

  Future<List<Map<String, dynamic>>> geocodeHospital(String query, {double? biasLat, double? biasLon}) async {
    final cleanQ = query.trim();
    if (_token.isEmpty || cleanQ.length < 2) return [];
    try {
      final params = <String, String>{'q': cleanQ};
      if (biasLat != null && biasLon != null && (biasLat != 0.0 || biasLon != 0.0)) {
        params['lat'] = biasLat.toString();
        params['lon'] = biasLon.toString();
      }
      final uri = Uri.parse('$_apiBaseUrl/auth/geocode-hospital').replace(queryParameters: params);
      final res = await http.get(
        uri,
        headers: {'Authorization': 'Bearer $_token'},
      ).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200 && res.body.isNotEmpty) {
        final data = jsonDecode(res.body);
        if (data is Map && data['success'] == true && data['matches'] is List) {
          return (data['matches'] as List)
              .whereType<Map>()
              .map((m) => Map<String, dynamic>.from(m))
              .toList();
        }
      }
    } catch (_) {}
    return [];
  }

  Future<String?> reverseGeocodeCoords(double lat, double lon) async {
    if (_token.isEmpty) return null;
    try {
      final res = await http.get(
        Uri.parse('$_apiBaseUrl/auth/reverse-geocode?lat=$lat&lon=$lon'),
        headers: {'Authorization': 'Bearer $_token'},
      ).timeout(const Duration(seconds: 5));
      if (res.statusCode == 200 && res.body.isNotEmpty) {
        final data = jsonDecode(res.body);
        if (data is Map && data['success'] == true) {
          final addr = (data['address'] ?? '').toString().trim();
          if (addr.isNotEmpty) return addr;
        }
      }
    } catch (_) {}
    return null;
  }

  Future<void> autoDetectRealTimeGpsLocation() async {
    if (kIsWeb) {
      final fix = await getBrowserGpsFix();
      if (fix['ok'] == true) {
        final lat = (fix['lat'] as num).toDouble();
        final lon = (fix['lon'] as num).toDouble();
        final resolved = await reverseGeocodeCoords(lat, lon);
        final addr = (resolved != null && resolved.isNotEmpty)
            ? resolved
            : ((_userAddress.isNotEmpty && !_userAddress.contains('Jubilee Hills'))
                ? _userAddress
                : 'Live GPS: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}');
        updateGpsLocation(lat, lon, addr);
        return;
      }
    }
    try {
      final res = await http.get(Uri.parse('http://ip-api.com/json')).timeout(const Duration(seconds: 4));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data['status'] == 'success') {
          final lat = (data['lat'] as num).toDouble();
          final lon = (data['lon'] as num).toDouble();
          final city = data['city'] ?? 'Live Location';
          final region = data['regionName'] ?? '';
          updateGpsLocation(lat, lon, '$city, $region');
        }
      }
    } catch (e) {
      debugPrint('Auto IP Location detection error: $e');
    }
  }

  String get socketBaseUrl => _apiBaseUrl.replaceAll('/api', '');

  Future<http.Response> postAuth(
    String endpoint,
    Map<String, dynamic> body, {
    Duration timeout = const Duration(seconds: 5),
  }) async {
    final candidateUrls = <String>[];
    if (kIsWeb) {
      final host = Uri.base.host.isNotEmpty ? Uri.base.host : 'localhost';
      candidateUrls.add('http://$host:5000/api/auth/$endpoint');
      candidateUrls.add('http://localhost:5000/api/auth/$endpoint');
      candidateUrls.add('http://127.0.0.1:5000/api/auth/$endpoint');
    } else {
      if (_configuredApiHost.isNotEmpty) {
        candidateUrls.add('http://$_configuredApiHost:5000/api/auth/$endpoint');
      }
      candidateUrls.add('$_apiBaseUrl/auth/$endpoint');
      if (defaultTargetPlatform == TargetPlatform.android) {
        candidateUrls.add('http://10.0.2.2:5000/api/auth/$endpoint');
      }
      candidateUrls.add('http://localhost:5000/api/auth/$endpoint');
      candidateUrls.add('http://127.0.0.1:5000/api/auth/$endpoint');
    }

    Object? lastException;
    for (final u in candidateUrls.toSet()) {
      try {
        debugPrint('LOGIN API URL ATTEMPT: $u');
        final response = await http.post(
          Uri.parse(u),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(body),
        ).timeout(timeout);
        
        debugPrint('LOGIN HTTP STATUS: ${response.statusCode}');
        _apiBaseUrl = u.replaceAll('/auth/$endpoint', '');
        notifyListeners();
        return response;
      } catch (e) {
        debugPrint('LOGIN NETWORK ERROR on $u: $e');
        lastException = e;
      }
    }
    throw lastException ?? Exception('Unable to fetch backend server');
  }

  Future<http.Response> getAuthPublic(String endpointWithQuery) async {
    final candidateUrls = <String>[];
    if (kIsWeb) {
      final host = Uri.base.host.isNotEmpty ? Uri.base.host : 'localhost';
      candidateUrls.add('http://$host:5000/api/auth/$endpointWithQuery');
      candidateUrls.add('http://localhost:5000/api/auth/$endpointWithQuery');
      candidateUrls.add('http://127.0.0.1:5000/api/auth/$endpointWithQuery');
    } else {
      if (_configuredApiHost.isNotEmpty) {
        candidateUrls.add('http://$_configuredApiHost:5000/api/auth/$endpointWithQuery');
      }
      candidateUrls.add('$_apiBaseUrl/auth/$endpointWithQuery');
      if (defaultTargetPlatform == TargetPlatform.android) {
        candidateUrls.add('http://10.0.2.2:5000/api/auth/$endpointWithQuery');
      }
      candidateUrls.add('http://localhost:5000/api/auth/$endpointWithQuery');
      candidateUrls.add('http://127.0.0.1:5000/api/auth/$endpointWithQuery');
    }

    Object? lastException;
    for (final u in candidateUrls.toSet()) {
      try {
        final response = await http.get(Uri.parse(u)).timeout(const Duration(seconds: 5));
        return response;
      } catch (e) {
        lastException = e;
      }
    }
    throw lastException ?? Exception('Unable to reach backend server');
  }

  Future<Map<String, dynamic>> requestPasswordReset(String email) async {
    try {
      final res = await postAuth(
        'forgot-password',
        {'email': email.trim()},
        timeout: const Duration(seconds: 15),
      );
      final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      final bool ok = res.statusCode == 200 && data['success'] == true && data['emailSent'] == true;
      return {
        'success': ok,
        'emailSent': data['emailSent'] == true,
        'errorType': (data['errorType'] ?? '').toString(),
        'message': (data['message'] ?? (ok ? 'Password reset instructions sent.' : 'Unable to send password reset link.')).toString(),
      };
    } catch (e) {
      return {
        'success': false,
        'emailSent': false,
        'errorType': 'NETWORK_ERROR',
        'message': 'Unable to reach backend server to send reset link. Please check your connection and try again.',
      };
    }
  }

  Future<Map<String, dynamic>> validateResetToken(String token) async {
    final cleanToken = token.trim();
    if (cleanToken.isEmpty) {
      return {
        'success': false,
        'valid': false,
        'reason': 'invalid',
        'message': 'This password reset link is missing its security token.',
      };
    }
    try {
      final res = await getAuthPublic('reset-password/validate?token=${Uri.encodeComponent(cleanToken)}');
      final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      final bool valid = res.statusCode == 200 && data['valid'] == true;
      return {
        'success': valid,
        'valid': valid,
        'reason': (data['reason'] ?? (valid ? 'valid' : 'invalid')).toString(),
        'message': (data['message'] ?? (valid ? 'Valid reset link.' : 'Invalid or expired password reset link.')).toString(),
        'expiresAt': data['expiresAt'],
      };
    } catch (e) {
      return {
        'success': false,
        'valid': false,
        'reason': 'network_error',
        'message': 'Unable to verify password reset link with the backend server. Please try again.',
      };
    }
  }

  Future<Map<String, dynamic>> confirmPasswordReset({
    required String token,
    required String newPassword,
    required String confirmPassword,
  }) async {
    try {
      final res = await postAuth('reset-password', {
        'token': token.trim(),
        'newPassword': newPassword,
        'confirmPassword': confirmPassword,
      });
      final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      final bool ok = res.statusCode == 200 && data['success'] == true;
      return {
        'success': ok,
        'message': (data['message'] ?? (ok ? 'Password updated successfully.' : 'Unable to reset password.')).toString(),
      };
    } catch (e) {
      return {
        'success': false,
        'message': 'Unable to update password due to a network error. Please try again.',
      };
    }
  }
  
  // Real-Time GPS Location State
  double _userLat = 17.4399;
  double _userLon = 78.4983;
  String _userAddress = 'Jubilee Hills, Hyderabad (Live GPS)';

  // Socket.io and Simulation State
  IO.Socket? socket;
  bool isSimulating = false;
  String simRequestId = '';
  String simStatus = 'Pending';
  String simMessage = 'Simulating request creation...';
  Map<String, dynamic>? simDonor;

  String get token => _token;
  Map<String, dynamic>? get user => _user;
  String get apiBaseUrl => _apiBaseUrl;
  bool get isAuthenticated => token.isNotEmpty;
  String get role => (user?['role'] ?? 'User').toString().trim();
  bool get isDonor => role.toUpperCase() == 'DONOR';
  bool get isUser => !isDonor;
  String get canonicalRole => isDonor ? 'DONOR' : 'REQUEST_BLOOD_USER';
  String get roleLabel => isDonor ? 'Blood Donor' : 'Request Blood User';

  bool isSharingLiveLocation = false;
  String locationPermissionError = '';
  StreamSubscription<dynamic>? _liveGpsSub;
  Timer? _liveGpsHeartbeat;
  DateTime? _lastGpsPushAt;
  
  double get userLat => _userLat;
  double get userLon => _userLon;
  String get userAddress => _userAddress;
  int unreadNotificationsCount = 0;

  Future<void> fetchUnreadCount() async {
    if (_token.isEmpty) return;
    try {
      final res = await http.get(
        Uri.parse('$apiBaseUrl/notifications/unread-count'),
        headers: {'Authorization': 'Bearer $_token'},
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data['success'] == true && data['unreadCount'] != null) {
          unreadNotificationsCount = data['unreadCount'];
          notifyListeners();
        }
      }
    } catch (_) {}
  }

  void updateGpsLocation(double lat, double lon, String addr) {
    _userLat = lat;
    _userLon = lon;
    _userAddress = addr;
    if (_user != null) {
      _user!['location'] = {
        'type': 'Point',
        'coordinates': [lon, lat]
      };
      if (_token.isNotEmpty) {
        saveStoredAuthSession(_token, _user!);
      }
    }
    // Stream live location update ONLY when user has granted locationConsent
    if (_user?['locationConsent'] == true && socket != null && socket!.connected) {
      socket!.emit('update_user_location', {
        'coordinates': [lon, lat],
        'lat': lat,
        'lon': lon,
      });
    }
    notifyListeners();
  }

  Future<Map<String, dynamic>?> fetchRealGpsFix(
    BuildContext context, {
    bool showSnackBar = true,
    bool saveToProfile = false,
    bool resolveAddress = true,
  }) async {
    final fix = await getBrowserGpsFix();
    if (fix['ok'] == true) {
      final lat = (fix['lat'] as num).toDouble();
      final lon = (fix['lon'] as num).toDouble();
      String? resolvedAddr;
      if (resolveAddress && _token.isNotEmpty) {
        resolvedAddr = await reverseGeocodeCoords(lat, lon);
      }
      final nextAddr = (resolvedAddr != null && resolvedAddr.isNotEmpty)
          ? resolvedAddr
          : ((_userAddress.isNotEmpty && !_userAddress.contains('Jubilee Hills'))
              ? _userAddress
              : 'Live GPS: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}');

      updateGpsLocation(lat, lon, nextAddr);

      bool saved = false;
      if (saveToProfile && _token.isNotEmpty) {
        final payload = <String, dynamic>{
          'coordinates': [lon, lat],
        };
        if (resolvedAddr != null && resolvedAddr.isNotEmpty) {
          payload['address'] = resolvedAddr;
        }
        final saveRes = await updateUserProfileWithResult(payload);
        saved = saveRes['success'] == true;
      }

      if (showSnackBar && context.mounted) {
        final label = (resolvedAddr != null && resolvedAddr.isNotEmpty)
            ? resolvedAddr
            : '${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}';
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              content: Text('🎯 Live GPS updated: $label', style: const TextStyle(color: Colors.white)),
              backgroundColor: const Color(0xFF16A34A),
            ),
          );
      }
      return {
        'lat': lat,
        'lon': lon,
        'address': resolvedAddr ?? '',
        'saved': saved,
      };
    } else {
      if (showSnackBar && context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              backgroundColor: const Color(0xFFDC2626),
              content: Text(
                (fix['error'] ?? 'GPS unavailable. Please allow location permission or enter coordinates manually.').toString(),
                style: const TextStyle(color: Colors.white),
              ),
            ),
          );
      }
      return null;
    }
  }

  Future<bool> updateRequesterLiveLocation(BuildContext context, {String? requestId}) async {
    if (_token.isEmpty || isDonor) return false;
    final fix = await getBrowserGpsFix();
    double? lat;
    double? lon;
    if (fix['ok'] == true) {
      lat = (fix['lat'] as num).toDouble();
      lon = (fix['lon'] as num).toDouble();
    } else if (!kIsWeb && (_userLat != 0.0 || _userLon != 0.0)) {
      lat = _userLat;
      lon = _userLon;
    } else {
      if (context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              backgroundColor: const Color(0xFFDC2626),
              content: Text(
                (fix['error'] ?? 'GPS unavailable. Please allow location access to refresh requester location.').toString(),
                style: const TextStyle(color: Colors.white),
              ),
            ),
          );
      }
      return false;
    }

    final resolved = await reverseGeocodeCoords(lat, lon);
    final addr = (resolved != null && resolved.isNotEmpty)
        ? resolved
        : ((_userAddress.isNotEmpty && !_userAddress.contains('Jubilee Hills'))
            ? _userAddress
            : 'Live GPS: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}');
    updateGpsLocation(lat, lon, addr);

    bool savedOk = false;
    try {
      if (requestId != null && requestId.isNotEmpty) {
        final res = await http.put(
          Uri.parse('$_apiBaseUrl/requests/$requestId/requester-location'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $_token',
          },
          body: jsonEncode({
            'coordinates': [lon, lat],
            'locationConsent': true,
            'source': 'GPS',
          }),
        );
        savedOk = res.statusCode == 200;
      } else {
        final saveRes = await updateUserProfileWithResult({
          'coordinates': [lon, lat],
          'requesterLocationConsent': true,
          if (resolved != null && resolved.isNotEmpty) 'address': resolved,
        });
        savedOk = saveRes['success'] == true;
      }
    } catch (_) {}

    if (socket != null && socket!.connected) {
      socket!.emit('update_requester_location', {
        if (requestId != null && requestId.isNotEmpty) 'requestId': requestId,
        'coordinates': [lon, lat],
        'lat': lat,
        'lon': lon,
        'locationConsent': true,
      });
    }

    if (context.mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            behavior: SnackBarBehavior.floating,
            backgroundColor: savedOk ? const Color(0xFF0284C7) : Colors.orange.shade800,
            content: Text(
              savedOk
                  ? '📍 Requester live location updated: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}'
                  : 'Requester GPS updated locally (${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)})',
              style: const TextStyle(color: Colors.white),
            ),
          ),
        );
    }
    return savedOk;
  }

  String? _lastProfileError;
  String? get lastProfileError => _lastProfileError;

  Future<Map<String, dynamic>> updateUserProfileWithResult(Map<String, dynamic> body) async {
    _lastProfileError = null;
    if (_token.isEmpty) {
      _lastProfileError = 'Session expired. Please login again.';
      return {'success': false, 'message': _lastProfileError};
    }

    final payload = Map<String, dynamic>.from(body);
    final existingId = (_user?['id'] ?? _user?['_id'] ?? '').toString();
    if (existingId.isNotEmpty && !payload.containsKey('userId')) {
      payload['userId'] = existingId;
    }

    try {
      final res = await http.put(
        Uri.parse('$_apiBaseUrl/auth/profile'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $_token'
        },
        body: jsonEncode(payload),
      ).timeout(const Duration(seconds: 10));

      Map<String, dynamic> data = {};
      if (res.body.isNotEmpty) {
        try {
          final decoded = jsonDecode(res.body);
          if (decoded is Map) {
            data = Map<String, dynamic>.from(decoded);
          }
        } catch (_) {}
      }

      if (res.statusCode == 401) {
        logout();
        _lastProfileError = (data['message'] ?? 'Session expired. Please login again.').toString();
        return {'success': false, 'message': _lastProfileError};
      }

      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true && data['user'] != null) {
        _user = Map<String, dynamic>.from(data['user'] as Map);
        _syncCoordsFromUser(_user);
        saveStoredAuthSession(_token, _user!);
        if (socket != null && socket!.connected) {
          socket!.emit('toggle_availability', {
            'name': _user!['name'],
            'isAvailable': _user!['isAvailable']
          });
        }
        notifyListeners();
        return {'success': true, 'message': 'Profile updated successfully.'};
      }

      _lastProfileError = (data['message'] ?? 'Request failed (${res.statusCode}).').toString();
      return {'success': false, 'message': _lastProfileError};
    } catch (e) {
      debugPrint('Error updating profile: $e');
      _lastProfileError = 'Network error updating profile. Please verify backend connection.';
      return {'success': false, 'message': _lastProfileError};
    }
  }

  Future<bool> updateUserProfile(Map<String, dynamic> body) async {
    final res = await updateUserProfileWithResult(body);
    return res['success'] == true;
  }

  Future<void> fetchCurrentUser() async {
    if (_token.isEmpty) return;
    try {
      final res = await http.get(
        Uri.parse('$_apiBaseUrl/auth/me'),
        headers: {'Authorization': 'Bearer $_token'},
      );
      if (res.statusCode == 401) {
        logout();
        return;
      }
      final data = jsonDecode(res.body);
      if (data['success'] == true && data['user'] != null) {
        _user = Map<String, dynamic>.from(data['user'] as Map);
        _syncCoordsFromUser(_user);
        saveStoredAuthSession(_token, _user!);
        resumeLiveLocationSharingIfConsented();
        notifyListeners();
      }
    } catch (e) {
      debugPrint('Error fetching current user: $e');
    }
  }

  void setAuth(String token, Map<String, dynamic> user) {
    _token = token;
    _user = Map<String, dynamic>.from(user);
    _syncCoordsFromUser(_user);
    saveStoredAuthSession(_token, _user!);
    fetchCurrentUser();
    if (!_hasValidStoredCoordinates(_user)) {
      autoDetectRealTimeGpsLocation();
    }
    notifyListeners();
    initSocket();
  }

  Future<void> _pushConsentedGpsFix(double lat, double lon, {bool force = false}) async {
    final now = DateTime.now();
    if (!force && _lastGpsPushAt != null && now.difference(_lastGpsPushAt!).inSeconds < 3) {
      return;
    }
    _lastGpsPushAt = now;
    _userLat = lat;
    _userLon = lon;
    if (_userAddress.isEmpty || _userAddress.startsWith('Live GPS:') || _userAddress.contains('Jubilee Hills')) {
      _userAddress = 'Live GPS: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}';
    }
    isSharingLiveLocation = true;
    locationPermissionError = '';
    if (_user != null) {
      _user!['locationConsent'] = true;
      _user!['locationUpdatedAt'] = now.toIso8601String();
      _user!['location'] = {'type': 'Point', 'coordinates': [lon, lat]};
      if (_token.isNotEmpty) {
        saveStoredAuthSession(_token, _user!);
      }
    }
    notifyListeners();

    if (_token.isNotEmpty) {
      try {
        await updateUserProfileWithResult({
          'coordinates': [lon, lat],
          'locationConsent': true,
        });
      } catch (_) {}
      if (socket == null) {
        initSocket();
      }
    }

    if (socket != null && socket!.connected) {
      socket!.emit('update_user_location', {
        'coordinates': [lon, lat],
        'lat': lat,
        'lon': lon,
      });
    }
  }

  void _startContinuousGpsStreams() {
    if (!kIsWeb) return;
    _liveGpsSub?.cancel();
    _liveGpsSub = watchBrowserGps(
      onFix: (lat, lon) => _pushConsentedGpsFix(lat, lon),
      onError: (errMsg, denied) {
        locationPermissionError = errMsg;
        if (denied) {
          stopLiveLocationSharing();
        } else {
          notifyListeners();
        }
      },
    );
    _liveGpsHeartbeat?.cancel();
    _liveGpsHeartbeat = Timer.periodic(const Duration(seconds: 10), (_) async {
      if (!isSharingLiveLocation || !isDonor || _token.isEmpty) return;
      final now = DateTime.now();
      if (_lastGpsPushAt != null && now.difference(_lastGpsPushAt!).inSeconds < 8) return;
      final fix = await getBrowserGpsFix();
      if (fix['ok'] == true && isSharingLiveLocation) {
        await _pushConsentedGpsFix((fix['lat'] as num).toDouble(), (fix['lon'] as num).toDouble(), force: true);
      } else if (fix['denied'] == true) {
        locationPermissionError = (fix['error'] ?? 'Location permission denied.').toString();
        await stopLiveLocationSharing();
      }
    });
  }

  Future<void> resumeLiveLocationSharingIfConsented() async {
    if (!kIsWeb || !isDonor || _token.isEmpty) return;
    if (_user?['locationConsent'] != true) return;
    if (_liveGpsSub != null) return;
    final fix = await getBrowserGpsFix();
    if (fix['ok'] == true && _user?['locationConsent'] == true) {
      await _pushConsentedGpsFix((fix['lat'] as num).toDouble(), (fix['lon'] as num).toDouble(), force: true);
      _startContinuousGpsStreams();
    } else if (fix['denied'] == true) {
      locationPermissionError = (fix['error'] ?? 'Location permission denied.').toString();
      await stopLiveLocationSharing();
    }
  }

  Future<bool> startLiveLocationSharing(BuildContext context) async {
    if (!isDonor || _token.isEmpty) return false;

    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF121620),
        title: const Text('Share Live Location?', style: TextStyle(color: Colors.white)),
        content: const Text(
          'Allow LifeLink AI to share your real-time GPS location ONLY with the user whose active blood request you accepted? You can stop sharing anytime.',
          style: TextStyle(color: Colors.white70, fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Deny', style: TextStyle(color: Colors.grey)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Allow GPS Sharing'),
          ),
        ],
      ),
    );

    if (confirmed != true) {
      locationPermissionError = 'Location permission denied. Live GPS sharing was not enabled.';
      notifyListeners();
      if (context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              backgroundColor: Colors.orange.shade800,
              content: Text(locationPermissionError, style: const TextStyle(color: Colors.white)),
            ),
          );
      }
      return false;
    }

    locationPermissionError = '';
    notifyListeners();

    final fix = await getBrowserGpsFix();
    if (fix['ok'] == true) {
      await _pushConsentedGpsFix((fix['lat'] as num).toDouble(), (fix['lon'] as num).toDouble(), force: true);
      _startContinuousGpsStreams();
      if (context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            const SnackBar(
              behavior: SnackBarBehavior.floating,
              backgroundColor: Color(0xFF10B981),
              content: Text('📍 Live location sharing started for the active requester.', style: TextStyle(color: Colors.white)),
            ),
          );
      }
      return true;
    } else if (!kIsWeb && _userLat != 0.0 && _userLon != 0.0) {
      await _pushConsentedGpsFix(_userLat, _userLon, force: true);
      return true;
    } else {
      isSharingLiveLocation = false;
      locationPermissionError = (fix['error'] ?? 'Unable to access GPS location.').toString();
      notifyListeners();
      if (context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              backgroundColor: const Color(0xFFDC2626),
              content: Text(locationPermissionError, style: const TextStyle(color: Colors.white)),
            ),
          );
      }
      return false;
    }
  }

  Future<void> stopLiveLocationSharing({bool notifyServer = true}) async {
    _liveGpsHeartbeat?.cancel();
    _liveGpsHeartbeat = null;
    await _liveGpsSub?.cancel();
    _liveGpsSub = null;
    isSharingLiveLocation = false;
    locationPermissionError = '';
    if (_user != null) {
      _user!['locationConsent'] = false;
      if (_token.isNotEmpty) {
        saveStoredAuthSession(_token, _user!);
      }
    }
    notifyListeners();

    if (notifyServer && _token.isNotEmpty) {
      try {
        await updateUserProfileWithResult({'locationConsent': false});
      } catch (_) {}
      if (socket != null && socket!.connected) {
        socket!.emit('stop_location_sharing');
      }
    }
  }

  void logout() {
    _liveGpsHeartbeat?.cancel();
    _liveGpsHeartbeat = null;
    _liveGpsSub?.cancel();
    _liveGpsSub = null;
    isSharingLiveLocation = false;
    locationPermissionError = '';
    _token = '';
    _user = null;
    isSimulating = false;
    simRequestId = '';
    simStatus = 'Pending';
    simDonor = null;
    clearStoredAuthSession();
    if (socket != null) {
      socket!.disconnect();
      socket = null;
    }
    notifyListeners();
  }

  void updateAvailable(bool val) {
    if (_user != null) {
      _user!['isAvailable'] = val;
      if (socket != null && socket!.connected) {
        socket!.emit('toggle_availability', {
          'name': _user!['name'],
          'isAvailable': val
        });
      }
      notifyListeners();
    }
  }

  void addPoints(int pts) {
    if (_user != null) {
      _user!['rewardsPoints'] = (_user!['rewardsPoints'] ?? 0) + pts;
      _user!['completedDonations'] = (_user!['completedDonations'] ?? 0) + 1;
      notifyListeners();
    }
  }

  // Socket Connection and Global Real-Time Event Listener Setup
  void initSocket() {
    if (socket == null) {
      socket = IO.io(socketBaseUrl, IO.OptionBuilder()
        .setTransports(['websocket'])
        .setAuth({'token': _token})
        .disableAutoConnect()
        .build());
      socket!.connect();
      socket!.onConnect((_) {
        debugPrint('⚡ Mobile connected to real-time WebSocket server.');
        if (_user?['locationConsent'] == true && (_userLat != 0.0 || _userLon != 0.0)) {
          socket!.emit('update_user_location', {
            'coordinates': [_userLon, _userLat],
            'lat': _userLat,
            'lon': _userLon,
          });
        }
      });

      socket!.on('donor_location_sharing_stopped', (data) {
        if (data is Map && data['reason'] != null) {
          stopLiveLocationSharing(notifyServer: false);
        }
        notifyListeners();
      });

      socket!.on('donation_confirmed', (_) {
        stopLiveLocationSharing(notifyServer: false);
        fetchCurrentUser();
        fetchUnreadCount();
        notifyListeners();
      });

      socket!.on('patient_confirmation_updated', (_) {
        stopLiveLocationSharing(notifyServer: false);
        fetchCurrentUser();
        fetchUnreadCount();
        notifyListeners();
      });

      socket!.on('new_request', (data) {
        debugPrint('🚨 Mobile received live new emergency request: $data');
        notifyListeners();
      });

      socket!.on('user_location_changed', (data) {
        debugPrint('📍 Mobile received real-time user location stream: $data');
      });

      socket!.on('donor_availability_updated', (data) {
        debugPrint('🟢 Mobile received donor availability update: $data');
        notifyListeners();
      });

      socket!.on('donor_accepted_notification', (data) {
        debugPrint('🟢 Donor accepted blood request: $data');
        notifyListeners();
      });

      socket!.on('donor_rejected_notification', (data) {
        debugPrint('🔴 Donor rejected blood request: $data');
        fetchUnreadCount();
        notifyListeners();
      });

      socket!.on('new_notification', (data) {
        debugPrint('🔔 New notification received: $data');
        fetchUnreadCount();
        notifyListeners();
      });

      socket!.on('inventory_updated', (data) {
        debugPrint('📦 Mobile received live blood stock update: $data');
        notifyListeners();
      });
    }
  }

  void startSimulation(String reqId, Map<String, dynamic> donor) {
    simRequestId = reqId;
    simDonor = donor;
    simStatus = 'Pending';
    simMessage = 'E2E Simulation started.';
    isSimulating = true;
    notifyListeners();

    initSocket();
    socket!.emit('join_request_room', {'requestId': reqId});

    // Remove existing handlers to avoid duplications
    socket!.off('simulation_update');
    socket!.off('new_request_status');
    socket!.off('request_status_$reqId');

    socket!.on('simulation_update', (data) {
      if (data['requestId'] == reqId) {
        if (data['status'] != null) simStatus = data['status'];
        if (data['message'] != null) simMessage = data['message'];
        notifyListeners();
      }
    });

    socket!.on('new_request_status', (data) {
      if (data['requestId'] == reqId) {
        if (data['status'] != null) simStatus = data['status'];
        if (data['message'] != null) simMessage = data['message'];
        notifyListeners();
      }
    });

    socket!.on('request_status_$reqId', (data) {
      if (data['status'] != null) simStatus = data['status'];
      if (data['message'] != null) simMessage = data['message'];
      notifyListeners();
    });
  }

  void updateSimulationStatus({
    bool? simulating,
    String? status,
    String? message,
    String? reqId,
    Map<String, dynamic>? donor,
  }) {
    if (simulating != null) isSimulating = simulating;
    if (status != null) simStatus = status;
    if (message != null) simMessage = message;
    if (reqId != null) simRequestId = reqId;
    if (donor != null) simDonor = donor;
    notifyListeners();
  }

  void resetSimulation() {
    isSimulating = false;
    simRequestId = '';
    simStatus = 'Pending';
    simDonor = null;
    notifyListeners();
  }
}

class AuthWrapper extends StatelessWidget {
  const AuthWrapper({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    return auth.isAuthenticated ? const MainDashboard() : const AuthScreen();
  }
}

// Onboarding Authentication View
class AuthScreen extends StatefulWidget {
  final String? initialNotice;
  const AuthScreen({super.key, this.initialNotice});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool isLogin = true;
  bool isLoading = false;
  bool obscurePassword = true;
  final emailController = TextEditingController();
  final passwordController = TextEditingController();
  final nameController = TextEditingController();
  final phoneController = TextEditingController();
  final addressController = TextEditingController();
  String selectedRole = 'DONOR';
  String selectedBlood = 'O+';

  @override
  void dispose() {
    emailController.dispose();
    passwordController.dispose();
    nameController.dispose();
    phoneController.dispose();
    addressController.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (isLoading) return;
    final cleanEmail = emailController.text.trim().toLowerCase();
    final cleanPass = passwordController.text;
    final cleanName = nameController.text.trim();
    final cleanPhone = phoneController.text.trim();
    final cleanAddress = addressController.text.trim();

    if (cleanEmail.isEmpty || cleanPass.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter your email and password.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    if (!isLogin) {
      if (cleanName.isEmpty || cleanPhone.isEmpty || cleanAddress.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Full name, phone number, and address are required to register.'),
            backgroundColor: Color(0xFFDC2626),
          ),
        );
        return;
      }
    }

    setState(() => isLoading = true);

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final endpoint = isLogin ? 'login' : 'register';

    final body = isLogin
        ? {'email': cleanEmail, 'password': cleanPass}
        : {
            'name': cleanName,
            'email': cleanEmail,
            'password': cleanPass,
            'role': selectedRole,
            'bloodGroup': selectedBlood,
            'phone': cleanPhone,
            'address': cleanAddress,
            'coordinates': [auth.userLon, auth.userLat]
          };

    try {
      debugPrint('LOGIN CONNECTION ATTEMPT TO ENDPOINT: $endpoint');
      final response = await auth.postAuth(endpoint, body);
      debugPrint('LOGIN HTTP STATUS: ${response.statusCode}');

      if (!mounted) return;

      if (response.statusCode >= 500) {
        debugPrint('LOGIN SERVER ERROR: STATUS ${response.statusCode}');
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Server error. Please try again later.'),
            backgroundColor: Color(0xFFDC2626),
          ),
        );
        return;
      }

      final data = jsonDecode(response.body);

      if (data['success'] == true) {
        auth.setAuth(data['token'], data['user']);
      } else {
        debugPrint('LOGIN AUTH FAILURE MSG: ${data['message']}');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(data['message']?.toString() ?? 'Invalid email/phone or password.'),
            backgroundColor: const Color(0xFFDC2626),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      debugPrint('LOGIN NETWORK EXCEPTION: $e');

      String errorMessage = 'Unable to fetch backend server. Please check your connection and try again.';
      final eStr = e.toString().toLowerCase();
      if (e is TimeoutException || eStr.contains('timeout') || eStr.contains('timed out')) {
        errorMessage = 'Server connection timed out. Unable to fetch backend server.';
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(errorMessage),
          backgroundColor: const Color(0xFFDC2626),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => isLoading = false);
      }
    }
  }

  void _showForgotPasswordDialog() {
    final TextEditingController resetEmailCtrl = TextEditingController(
      text: emailController.text.trim(),
    );
    bool isSubmitting = false;
    String statusMessage = '';
    bool? statusSuccess;
    final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

    showDialog(
      context: context,
      barrierDismissible: true,
      builder: (ctx) => StatefulBuilder(
        builder: (dialogCtx, setDialogState) {
          Future<void> handleSubmit() async {
            if (isSubmitting) return;
            final entered = resetEmailCtrl.text.trim().toLowerCase();
            if (entered.isEmpty || !emailRegex.hasMatch(entered)) {
              setDialogState(() {
                statusSuccess = false;
                statusMessage = 'Please enter a valid registered email address.';
              });
              return;
            }

            setDialogState(() {
              isSubmitting = true;
              statusMessage = '';
              statusSuccess = null;
            });

            final auth = Provider.of<AuthProvider>(context, listen: false);
            final result = await auth.requestPasswordReset(entered);
            if (!dialogCtx.mounted) return;
            setDialogState(() {
              isSubmitting = false;
              statusSuccess = result['success'] == true && result['emailSent'] == true;
              statusMessage = (result['message'] ?? 'Unable to send reset link.').toString();
            });
          }

          return AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            backgroundColor: const Color(0xFF1E2430),
            title: const Row(
              children: [
                OfficialLifeLinkLogo(size: 32, padding: 3, borderRadius: 8),
                SizedBox(width: 10),
                Expanded(
                  child: Text('Forgot Password', style: TextStyle(color: Colors.white, fontSize: 18)),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Enter your registered email address and our backend will send a single-use, time-limited password reset link.',
                    style: TextStyle(color: Colors.grey, fontSize: 13),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: resetEmailCtrl,
                    enabled: !isSubmitting && statusSuccess != true,
                    keyboardType: TextInputType.emailAddress,
                    style: const TextStyle(color: Colors.white),
                    decoration: InputDecoration(
                      labelText: 'Registered Email Address',
                      prefixIcon: const Icon(Icons.email_outlined, size: 18),
                      filled: true,
                      fillColor: const Color(0xFF121620),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onSubmitted: (_) => handleSubmit(),
                  ),
                  if (statusMessage.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: (statusSuccess == true ? const Color(0xFF10B981) : const Color(0xFFEF4444))
                            .withOpacity(0.14),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: (statusSuccess == true ? const Color(0xFF10B981) : const Color(0xFFEF4444))
                              .withOpacity(0.45),
                        ),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            statusSuccess == true ? Icons.mark_email_read : Icons.error_outline,
                            size: 18,
                            color: statusSuccess == true ? const Color(0xFF34D399) : const Color(0xFFFCA5A5),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              statusMessage,
                              style: TextStyle(
                                fontSize: 12,
                                color: statusSuccess == true ? const Color(0xFFA7F3D0) : const Color(0xFFFECACA),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: isSubmitting ? null : () => Navigator.of(ctx).pop(),
                child: Text(
                  statusSuccess == true ? 'Done' : 'Cancel',
                  style: const TextStyle(color: Colors.grey),
                ),
              ),
              if (statusSuccess != true)
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFFF3E3E),
                    foregroundColor: Colors.white,
                    disabledBackgroundColor: const Color(0xFF991B1B),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  onPressed: isSubmitting ? null : handleSubmit,
                  child: isSubmitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Text('Send Reset Link'),
                ),
            ],
          );
        },
      ),
    ).whenComplete(resetEmailCtrl.dispose);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                elevation: 8,
                color: const Color(0xFF121620),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(20),
                  side: BorderSide(color: Colors.white.withOpacity(0.08), width: 1),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // Header Logo & Branding
                      Center(
                        child: Column(
                          children: [
                            const OfficialLifeLinkLogo(size: 74, padding: 6, borderRadius: 14),
                            const SizedBox(height: 12),
                            const Text(
                              'LifeLink AI',
                              style: TextStyle(
                                fontSize: 26,
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                                letterSpacing: 0.5,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              isLogin ? 'Welcome Back' : 'Create Account',
                              style: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFFFF3E3E),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              isLogin ? 'Sign in to access emergency blood network' : 'Fill in your details to register as a donor',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 13, color: Colors.grey[400]),
                            ),
                          ],
                        ),
                      ),
                      if (isLogin && widget.initialNotice != null && widget.initialNotice!.isNotEmpty) ...[
                        const SizedBox(height: 14),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xFF10B981).withOpacity(0.14),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFF10B981).withOpacity(0.45)),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.check_circle, color: Color(0xFF34D399), size: 18),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  widget.initialNotice!,
                                  style: const TextStyle(color: Color(0xFFA7F3D0), fontSize: 12),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 24),

                      // Form Fields
                      if (!isLogin) ...[
                        TextField(
                          controller: nameController,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Full Name',
                            prefixIcon: const Icon(Icons.person_outline, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: phoneController,
                          keyboardType: TextInputType.phone,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Phone Number',
                            prefixIcon: const Icon(Icons.phone_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: addressController,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Address',
                            prefixIcon: const Icon(Icons.location_on_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        DropdownButtonFormField<String>(
                          value: selectedRole,
                          dropdownColor: const Color(0xFF1E2430),
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Select Role',
                            prefixIcon: const Icon(Icons.badge_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          items: const [
                            DropdownMenuItem(value: 'REQUEST_BLOOD_USER', child: Text('Request Blood User')),
                            DropdownMenuItem(value: 'DONOR', child: Text('Blood Donor')),
                          ],
                          onChanged: (val) => setState(() => selectedRole = val!),
                        ),
                        const SizedBox(height: 14),
                        DropdownButtonFormField<String>(
                          value: selectedBlood,
                          dropdownColor: const Color(0xFF1E2430),
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Blood Group',
                            prefixIcon: const Icon(Icons.bloodtype_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          items: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                              .map((bg) => DropdownMenuItem(value: bg, child: Text(bg)))
                              .toList(),
                          onChanged: (val) => setState(() => selectedBlood = val!),
                        ),
                        const SizedBox(height: 14),
                      ],

                      // Email / Phone Input
                      TextField(
                        controller: emailController,
                        keyboardType: TextInputType.emailAddress,
                        style: const TextStyle(color: Colors.white),
                        decoration: InputDecoration(
                          labelText: 'Email Address or Phone',
                          hintText: 'user@example.com',
                          prefixIcon: const Icon(Icons.email_outlined, color: Colors.grey),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Password Input
                      TextField(
                        controller: passwordController,
                        obscureText: obscurePassword,
                        style: const TextStyle(color: Colors.white),
                        decoration: InputDecoration(
                          labelText: 'Password',
                          prefixIcon: const Icon(Icons.lock_outline, color: Colors.grey),
                          suffixIcon: IconButton(
                            icon: Icon(
                              obscurePassword ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                              color: Colors.grey,
                            ),
                            onPressed: () => setState(() => obscurePassword = !obscurePassword),
                          ),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),

                      // Forgot Password Option
                      if (isLogin) ...[
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton(
                            onPressed: _showForgotPasswordDialog,
                            child: const Text(
                              'Forgot Password?',
                              style: TextStyle(
                                color: Color(0xFFFF3E3E),
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                      ] else ...[
                        const SizedBox(height: 20),
                      ],

                      // Prominent Visible Login / Submit Button
                      SizedBox(
                        height: 52,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFFFF3E3E),
                            foregroundColor: Colors.white,
                            disabledBackgroundColor: const Color(0xFFCC3333),
                            disabledForegroundColor: Colors.white,
                            elevation: 4,
                            shadowColor: const Color(0xFFFF3E3E).withOpacity(0.4),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          onPressed: isLoading ? null : submit,
                          child: isLoading
                              ? const SizedBox(
                                  width: 24,
                                  height: 24,
                                  child: CircularProgressIndicator(
                                    color: Colors.white,
                                    strokeWidth: 2.5,
                                  ),
                                )
                              : Text(
                                  isLogin ? 'LOGIN' : 'REGISTER ACCOUNT',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                    letterSpacing: 1.0,
                                  ),
                                ),
                        ),
                      ),
                      const SizedBox(height: 20),

                      // Register / Login Switch Link
                      Center(
                        child: TextButton(
                          onPressed: () => setState(() => isLogin = !isLogin),
                          child: RichText(
                            text: TextSpan(
                              style: const TextStyle(fontSize: 14),
                              children: [
                                TextSpan(
                                  text: isLogin ? "Don't have an account? " : "Already have an account? ",
                                  style: TextStyle(color: Colors.grey[400]),
                                ),
                                TextSpan(
                                  text: isLogin ? "Register" : "Login",
                                  style: const TextStyle(
                                    color: Color(0xFFFF3E3E),
                                    fontWeight: FontWeight.bold,
                                    decoration: TextDecoration.underline,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class ResetPasswordScreen extends StatefulWidget {
  final String token;
  const ResetPasswordScreen({super.key, required this.token});

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  final TextEditingController _newPasswordCtrl = TextEditingController();
  final TextEditingController _confirmPasswordCtrl = TextEditingController();

  bool _isValidatingToken = true;
  bool _isTokenValid = false;
  String _tokenErrorMessage = '';

  bool _isSubmitting = false;
  bool _isResetComplete = false;
  bool _obscureNew = true;
  bool _obscureConfirm = true;
  String _submitErrorMessage = '';
  Timer? _redirectTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _validateToken();
      }
    });
  }

  @override
  void dispose() {
    _redirectTimer?.cancel();
    _newPasswordCtrl.dispose();
    _confirmPasswordCtrl.dispose();
    super.dispose();
  }

  Future<void> _validateToken() async {
    if (!mounted) return;
    if (!_isValidatingToken || _tokenErrorMessage.isNotEmpty) {
      setState(() {
        _isValidatingToken = true;
        _tokenErrorMessage = '';
      });
    }
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final res = await auth.validateResetToken(widget.token);
    if (!mounted) return;
    setState(() {
      _isValidatingToken = false;
      _isTokenValid = res['valid'] == true;
      _tokenErrorMessage = _isTokenValid
          ? ''
          : (res['message'] ?? 'This password reset link is invalid or expired.').toString();
    });
  }

  void _navigateToLogin({String? successNotice}) {
    clearPasswordResetUrlFromBrowser();
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(
        builder: (_) => AuthScreen(initialNotice: successNotice),
      ),
      (route) => false,
    );
  }

  Future<void> _submitReset() async {
    if (_isSubmitting) return;
    final newPass = _newPasswordCtrl.text;
    final confirmPass = _confirmPasswordCtrl.text;

    final strengthErr = validatePasswordStrengthMessage(newPass);
    if (strengthErr != null) {
      setState(() => _submitErrorMessage = strengthErr);
      return;
    }
    if (newPass != confirmPass) {
      setState(() => _submitErrorMessage = 'New password and confirm password do not match.');
      return;
    }

    setState(() {
      _isSubmitting = true;
      _submitErrorMessage = '';
    });

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final res = await auth.confirmPasswordReset(
      token: widget.token,
      newPassword: newPass,
      confirmPassword: confirmPass,
    );
    if (!mounted) return;

    if (res['success'] == true) {
      auth.logout();
      final notice = (res['message'] ?? 'Password Reset Successful. You can now log in with your new password.').toString();
      setState(() {
        _isSubmitting = false;
        _isResetComplete = true;
      });
      _redirectTimer?.cancel();
      _redirectTimer = Timer(const Duration(milliseconds: 1500), () {
        if (!mounted) return;
        _navigateToLogin(successNotice: notice);
      });
      return;
    }

    setState(() {
      _isSubmitting = false;
      _submitErrorMessage = (res['message'] ?? 'Unable to reset password.').toString();
    });
  }

  Widget _buildRuleRow(String label, bool passed) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: [
          Icon(
            passed ? Icons.check_circle : Icons.radio_button_unchecked,
            size: 15,
            color: passed ? const Color(0xFF10B981) : Colors.grey,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              label,
              style: TextStyle(
                fontSize: 12,
                color: passed ? const Color(0xFFA7F3D0) : Colors.grey,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = _newPasswordCtrl.text;
    final c = _confirmPasswordCtrl.text;
    final hasLength = p.length >= 8;
    final hasUpper = RegExp(r'[A-Z]').hasMatch(p);
    final hasLower = RegExp(r'[a-z]').hasMatch(p);
    final hasDigit = RegExp(r'[0-9]').hasMatch(p);
    final hasSpecial = RegExp(r'[^A-Za-z0-9]').hasMatch(p);
    final matchesConfirm = p.isNotEmpty && p == c;

    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                elevation: 8,
                color: const Color(0xFF121620),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(20),
                  side: BorderSide(color: Colors.white.withOpacity(0.08), width: 1),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Column(
                          children: [
                            const OfficialLifeLinkLogo(size: 68, padding: 6, borderRadius: 14),
                            const SizedBox(height: 12),
                            const Text(
                              'Reset Password',
                              style: TextStyle(
                                fontSize: 24,
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                              ),
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Create a strong new password for your LifeLink AI account',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 13, color: Colors.grey),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 24),
                      if (_isValidatingToken)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 24),
                          child: Column(
                            children: [
                              CircularProgressIndicator(color: Color(0xFFFF3E3E)),
                              SizedBox(height: 14),
                              Text(
                                'Verifying secure reset link...',
                                style: TextStyle(color: Colors.white70, fontSize: 13),
                              ),
                            ],
                          ),
                        )
                      else if (_isResetComplete) ...[
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: const Color(0xFF10B981).withOpacity(0.14),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFF10B981).withOpacity(0.45)),
                          ),
                          child: const Column(
                            children: [
                              Icon(Icons.check_circle, color: Color(0xFF34D399), size: 36),
                              SizedBox(height: 10),
                              Text(
                                'Password Reset Successful',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: Color(0xFFA7F3D0),
                                  fontSize: 16,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              SizedBox(height: 6),
                              Text(
                                'Your password has been updated securely. Redirecting to Login...',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: Color(0xFFD1FAE5), fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          height: 48,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF10B981),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                            onPressed: () {
                              _redirectTimer?.cancel();
                              _navigateToLogin(
                                successNotice: 'Password Reset Successful. You can now log in with your new password.',
                              );
                            },
                            icon: const Icon(Icons.login, size: 18),
                            label: const Text('GO TO LOGIN'),
                          ),
                        ),
                      ] else if (!_isTokenValid) ...[
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEF4444).withOpacity(0.14),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFEF4444).withOpacity(0.45)),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Icon(Icons.error_outline, color: Color(0xFFFCA5A5)),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  _tokenErrorMessage,
                                  style: const TextStyle(color: Color(0xFFFECACA), fontSize: 13),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          height: 48,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFFF3E3E),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                            onPressed: () => _navigateToLogin(),
                            icon: const Icon(Icons.login, size: 18),
                            label: const Text('BACK TO LOGIN'),
                          ),
                        ),
                      ] else ...[
                        TextField(
                          controller: _newPasswordCtrl,
                          obscureText: _obscureNew,
                          style: const TextStyle(color: Colors.white),
                          onChanged: (_) => setState(() => _submitErrorMessage = ''),
                          decoration: InputDecoration(
                            labelText: 'New Password',
                            prefixIcon: const Icon(Icons.lock_outline),
                            suffixIcon: IconButton(
                              icon: Icon(_obscureNew ? Icons.visibility : Icons.visibility_off),
                              onPressed: () => setState(() => _obscureNew = !_obscureNew),
                            ),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                        const SizedBox(height: 16),
                        TextField(
                          controller: _confirmPasswordCtrl,
                          obscureText: _obscureConfirm,
                          style: const TextStyle(color: Colors.white),
                          onChanged: (_) => setState(() => _submitErrorMessage = ''),
                          decoration: InputDecoration(
                            labelText: 'Confirm New Password',
                            prefixIcon: const Icon(Icons.verified_user_outlined),
                            suffixIcon: IconButton(
                              icon: Icon(_obscureConfirm ? Icons.visibility : Icons.visibility_off),
                              onPressed: () => setState(() => _obscureConfirm = !_obscureConfirm),
                            ),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: Colors.white10),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              _buildRuleRow('At least 8 characters', hasLength),
                              _buildRuleRow('Uppercase (A-Z) and lowercase (a-z) letters', hasUpper && hasLower),
                              _buildRuleRow('At least one number (0-9)', hasDigit),
                              _buildRuleRow(r'At least one special character (!@#$%)', hasSpecial),
                              _buildRuleRow('Both passwords match', matchesConfirm),
                            ],
                          ),
                        ),
                        if (_submitErrorMessage.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEF4444).withOpacity(0.14),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFFEF4444).withOpacity(0.45)),
                            ),
                            child: Text(
                              _submitErrorMessage,
                              style: const TextStyle(color: Color(0xFFFECACA), fontSize: 12),
                            ),
                          ),
                        ],
                        const SizedBox(height: 20),
                        SizedBox(
                          height: 50,
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFFF3E3E),
                              foregroundColor: Colors.white,
                              disabledBackgroundColor: const Color(0xFF991B1B),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                            onPressed: _isSubmitting ? null : _submitReset,
                            child: _isSubmitting
                                ? const SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white),
                                  )
                                : const Text(
                                    'RESET PASSWORD',
                                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                                  ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextButton(
                          onPressed: _isSubmitting ? null : () => _navigateToLogin(),
                          child: const Text('Back to Login', style: TextStyle(color: Colors.grey)),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// Navigation Shell
class MainDashboard extends StatefulWidget {
  const MainDashboard({super.key});

  static MainDashboardState? of(BuildContext context) =>
      context.findAncestorStateOfType<MainDashboardState>();

  @override
  State<MainDashboard> createState() => MainDashboardState();
}

class MainDashboardState extends State<MainDashboard> {
  int selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      Provider.of<AuthProvider>(context, listen: false).fetchUnreadCount();
    });
  }

  void changeTab(int index) {
    setState(() {
      selectedIndex = index;
    });
  }

  final List<Widget> tabs = [
    const HomeTab(),
    const NearbyDonorsTab(),
    const NearbyRequestsTab(),
    const LiveMapTab(),
    const BloodBanksTab(),
    const EditProfileScreen(),
    const SosTab(),
    const ChatTab(),
    const AnalyzerTab(),
    const RewardsTab(),
  ];

  final List<String> tabTitles = [
    'Dashboard Overview',
    'Nearby Donors',
    'My Blood Requests',
    'Live Interactive Blood Map',
    'Nearby Hospitals & Blood Banks',
    'Profile & Settings',
    'Emergency SOS Broadcast',
    'AI Health Assistant',
    'Medical Report Scanner',
    'Rewards & Savior Wallet',
  ];

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    final user = auth.user;
    final userName = user?['name'] ?? 'LifeLink Savior';
    final userEmail = user?['email'] ?? 'user@lifelink.ai';
    final isDonor = auth.isDonor;
    final bloodGroup = user?['bloodGroup'] ?? 'O+';

    final int safeIndex = (selectedIndex >= 0 && selectedIndex < tabs.length) ? selectedIndex : 0;

    // Strict 2-role dashboard separation:
    // - Request Blood User: Nearby Donors (1) & My Blood Requests (2)
    // - Blood Donor: Nearby Blood Requests (1 or 2); Emergency SOS blocked
    String activeTitle = tabTitles[safeIndex];
    Widget activeBody = tabs[safeIndex];
    if (isDonor) {
      if (safeIndex == 1 || safeIndex == 2) {
        activeTitle = 'Nearby Blood Requests';
        activeBody = const NearbyRequestsTab();
      } else if (safeIndex == 6) {
        activeTitle = tabTitles[0];
        activeBody = tabs[0];
      }
    } else if (safeIndex == 2) {
      activeTitle = 'My Blood Requests';
      activeBody = const MyBloodRequestsTab();
    }

    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        elevation: 4,
        backgroundColor: const Color(0xFF121620),
        title: Row(
          children: [
            const OfficialLifeLinkLogo(size: 30, padding: 2, borderRadius: 7),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                activeTitle,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.bold,
                  color: Colors.white,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Notifications',
            icon: Stack(
              clipBehavior: Clip.none,
              children: [
                const Icon(Icons.notifications_outlined, color: Colors.white, size: 24),
                if (auth.unreadNotificationsCount > 0)
                  Positioned(
                    right: -2,
                    top: -2,
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: const BoxDecoration(
                        color: Color(0xFFFF3E3E),
                        shape: BoxShape.circle,
                      ),
                      constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                      child: Text(
                        auth.unreadNotificationsCount > 9 ? '9+' : '${auth.unreadNotificationsCount}',
                        style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
              ],
            ),
            onPressed: () => _showNotificationsModal(context),
          ),
          if (!isDonor)
            IconButton(
              tooltip: 'Emergency SOS',
              icon: const Icon(Icons.sos, color: Color(0xFFFF3E3E), size: 28),
              onPressed: () => changeTab(6),
            ),
          IconButton(
            tooltip: 'AI Assistant',
            icon: const Icon(Icons.smart_toy_outlined, color: Color(0xFF00D2FF), size: 24),
            onPressed: () => changeTab(7),
          ),
          IconButton(
            tooltip: 'Rewards Wallet',
            icon: const Icon(Icons.card_giftcard, color: Color(0xFFFFD700), size: 24),
            onPressed: () => changeTab(9),
          ),
          const SizedBox(width: 4),
        ],
      ),
      drawer: Drawer(
        backgroundColor: const Color(0xFF0F131C),
        child: Column(
          children: [
            UserAccountsDrawerHeader(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  colors: [Color(0xFF1E2430), Color(0xFF0F131C)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
              ),
              currentAccountPicture: CircleAvatar(
                backgroundColor: const Color(0xFFFF3E3E).withOpacity(0.2),
                child: Text(
                  userName.isNotEmpty ? userName[0].toUpperCase() : 'L',
                  style: const TextStyle(
                    color: Color(0xFFFF3E3E),
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              accountName: Row(
                children: [
                  Text(userName, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFF3E3E),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(bloodGroup, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                  ),
                ],
              ),
              accountEmail: Text(userEmail, style: TextStyle(color: Colors.grey[400], fontSize: 13)),
            ),
            Expanded(
              child: ListView(
                padding: EdgeInsets.zero,
                children: [
                  const Padding(
                    padding: EdgeInsets.fromLTRB(16, 12, 16, 6),
                    child: Row(
                      children: [
                        OfficialLifeLinkLogo(size: 28, padding: 2, borderRadius: 6),
                        SizedBox(width: 10),
                        Text(
                          'LifeLink AI',
                          style: TextStyle(
                            color: Color(0xFFFF3E3E),
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Divider(color: Colors.white10),
                  _drawerTile(Icons.dashboard_outlined, 'Dashboard & Stats', 0),
                  _drawerTile(Icons.map_outlined, 'Live Interactive Map', 3),
                  if (!isDonor) _drawerTile(Icons.sos_outlined, 'Emergency SOS Broadcast', 6, color: const Color(0xFFFF3E3E)),
                  if (!isDonor) _drawerTile(Icons.people_outline, 'Nearby Donors & AI Matcher', 1),
                  _drawerTile(Icons.notifications_active_outlined, isDonor ? 'Nearby Blood Requests' : 'My Blood Requests', 2),
                  _drawerTile(Icons.local_hospital_outlined, 'Nearby Hospitals & Blood Banks', 4),
                  _drawerTile(Icons.smart_toy_outlined, 'AI Assistant Chatbot', 7, color: const Color(0xFF00D2FF)),
                  _drawerTile(Icons.document_scanner_outlined, 'Medical Report Scanner', 8),
                  _drawerTile(Icons.card_giftcard_outlined, 'Rewards & Savior Wallet', 9, color: const Color(0xFFFFD700)),
                  const Divider(color: Colors.white10),
                  _drawerTile(Icons.person_outline, 'Profile & Settings', 5),
                ],
              ),
            ),
            const Divider(color: Colors.white10),
            ListTile(
              leading: const Icon(Icons.logout, color: Colors.redAccent),
              title: const Text('Logout', style: TextStyle(color: Colors.redAccent)),
              onTap: () {
                Navigator.of(context).pop();
                auth.logout();
              },
            ),
            const SizedBox(height: 12),
          ],
        ),
      ),
      body: activeBody,
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: isDonor
            ? (safeIndex == 1
                ? 1
                : (const [0, 2, 3, 4, 5].contains(safeIndex)
                    ? const [0, 2, 3, 4, 5].indexOf(safeIndex)
                    : 0))
            : (safeIndex > 5 ? 0 : safeIndex),
        type: BottomNavigationBarType.fixed,
        backgroundColor: const Color(0xFF121620),
        selectedItemColor: const Color(0xFFFF3E3E),
        unselectedItemColor: Colors.grey,
        selectedFontSize: 11,
        unselectedFontSize: 10,
        onTap: (index) {
          if (isDonor) {
            const donorTabIndices = [0, 2, 3, 4, 5];
            changeTab(donorTabIndices[index]);
          } else {
            changeTab(index);
          }
        },
        items: isDonor
            ? const [
                BottomNavigationBarItem(icon: Icon(Icons.home), label: 'Home'),
                BottomNavigationBarItem(icon: Icon(Icons.notifications_active), label: 'Requests'),
                BottomNavigationBarItem(icon: Icon(Icons.map), label: 'Live Map'),
                BottomNavigationBarItem(icon: Icon(Icons.local_hospital), label: 'Banks'),
                BottomNavigationBarItem(icon: Icon(Icons.person), label: 'Profile'),
              ]
            : const [
                BottomNavigationBarItem(icon: Icon(Icons.home), label: 'Home'),
                BottomNavigationBarItem(icon: Icon(Icons.people), label: 'Donors'),
                BottomNavigationBarItem(icon: Icon(Icons.notifications_active), label: 'Requests'),
                BottomNavigationBarItem(icon: Icon(Icons.map), label: 'Live Map'),
                BottomNavigationBarItem(icon: Icon(Icons.local_hospital), label: 'Banks'),
                BottomNavigationBarItem(icon: Icon(Icons.person), label: 'Profile'),
              ],
      ),
    );
  }

  Widget _drawerTile(IconData icon, String title, int index, {Color? color}) {
    final isSelected = selectedIndex == index;
    return ListTile(
      leading: Icon(icon, color: isSelected ? const Color(0xFFFF3E3E) : (color ?? Colors.grey[400])),
      title: Text(
        title,
        style: TextStyle(
          color: isSelected ? const Color(0xFFFF3E3E) : Colors.white,
          fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
          fontSize: 14,
        ),
      ),
      tileColor: isSelected ? const Color(0xFFFF3E3E).withOpacity(0.1) : null,
      onTap: () {
        Navigator.of(context).pop();
        changeTab(index);
      },
    );
  }

  void _showNotificationsModal(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    List<dynamic> notifs = [];
    bool isLoading = true;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            void loadNotifs() async {
              try {
                final res = await http.get(
                  Uri.parse('${auth.apiBaseUrl}/notifications'),
                  headers: {'Authorization': 'Bearer ${auth.token}'},
                );
                if (res.statusCode == 200) {
                  final data = jsonDecode(res.body);
                  if (data['success'] == true && data['notifications'] != null) {
                    setModalState(() {
                      notifs = data['notifications'];
                      isLoading = false;
                    });
                    auth.unreadNotificationsCount = data['unreadCount'] ?? 0;
                    return;
                  }
                }
              } catch (_) {}
              setModalState(() => isLoading = false);
            }

            if (isLoading && notifs.isEmpty) {
              loadNotifs();
            }

            return Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
              child: SizedBox(
                height: 520,
                child: Column(
                  children: [
                    Container(width: 40, height: 4, decoration: BoxDecoration(color: Colors.grey[700], borderRadius: BorderRadius.circular(2))),
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.notifications_active, color: Color(0xFFFF3E3E), size: 20),
                            SizedBox(width: 8),
                            Text('Notifications', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16)),
                          ],
                        ),
                        Row(
                          children: [
                            TextButton(
                              onPressed: () async {
                                try {
                                  await http.put(
                                    Uri.parse('${auth.apiBaseUrl}/notifications/mark-read'),
                                    headers: {'Authorization': 'Bearer ${auth.token}'},
                                  );
                                  auth.unreadNotificationsCount = 0;
                                  loadNotifs();
                                } catch (_) {}
                              },
                              child: const Text('Mark all read', style: TextStyle(color: Color(0xFF00D2FF), fontSize: 12)),
                            ),
                            IconButton(icon: const Icon(Icons.close, color: Colors.grey), onPressed: () => Navigator.of(ctx).pop()),
                          ],
                        ),
                      ],
                    ),
                    const Divider(color: Colors.white12),
                    Expanded(
                      child: isLoading
                          ? const Center(child: CircularProgressIndicator(color: Color(0xFFFF3E3E)))
                          : notifs.isEmpty
                              ? const Center(child: Text('No notifications yet', style: TextStyle(color: Colors.grey, fontSize: 14)))
                              : ListView.separated(
                                  itemCount: notifs.length,
                                  separatorBuilder: (_, __) => const Divider(color: Colors.white10),
                                  itemBuilder: (context, idx) {
                                    final n = notifs[idx];
                                    final isRead = n['isRead'] == true;
                                    final type = n['type'] ?? '';
                                    IconData iconData = Icons.notifications;
                                    Color iconColor = Colors.cyanAccent;
                                    if (type == 'BLOOD_REQUEST') {
                                      iconData = Icons.water_drop;
                                      iconColor = const Color(0xFFFF3E3E);
                                    } else if (type == 'REQUEST_ACCEPTED') {
                                      iconData = Icons.check_circle;
                                      iconColor = const Color(0xFF10B981);
                                    } else if (type == 'REQUEST_REJECTED') {
                                      iconData = Icons.cancel;
                                      iconColor = Colors.redAccent;
                                    }
                                    return ListTile(
                                      contentPadding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                                      leading: CircleAvatar(
                                        backgroundColor: iconColor.withOpacity(0.15),
                                        child: Icon(iconData, color: iconColor, size: 20),
                                      ),
                                      title: Text(
                                        n['title'] ?? 'Notification',
                                        style: TextStyle(
                                          color: isRead ? Colors.grey[300] : Colors.white,
                                          fontWeight: isRead ? FontWeight.normal : FontWeight.bold,
                                          fontSize: 14,
                                        ),
                                      ),
                                      subtitle: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          const SizedBox(height: 3),
                                          Text(
                                            n['message'] ?? '',
                                            style: const TextStyle(color: Colors.grey, fontSize: 12),
                                          ),
                                        ],
                                      ),
                                    );
                                  },
                                ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }
}

// 1. Home tab: Welcome Panel, Actions, and Persona Simulation Card
class HomeTab extends StatefulWidget {
  const HomeTab({super.key});

  @override
  State<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<HomeTab> {
  List<Map<String, dynamic>> activeRequests = [];
  Map<String, dynamic> dbStats = {
    'totalDonors': 0,
    'totalPatients': 0,
    'totalRequests': 0,
    'totalHospitals': 0,
  };
  bool isSimulatingBtn = false;
  bool isLoading = false;
  Map<String, dynamic>? donorEligibility;
  int patientConfirmedCount = 0;
  int pendingConfirmationsCount = 0;
  Timer? _sosRefreshTimer;
  IO.Socket? _socketRef;

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.user?['eligibility'] is Map) {
      donorEligibility = Map<String, dynamic>.from(auth.user!['eligibility'] as Map);
    }
    patientConfirmedCount = int.tryParse((auth.user?['completedDonations'] ?? 0).toString()) ?? 0;
    fetchRequests();
    fetchStats();
    fetchDonorEligibility();
    _sosRefreshTimer = Timer.periodic(const Duration(seconds: 8), (_) {
      fetchRequests();
      if (auth.isDonor) fetchDonorEligibility();
    });
    _socketRef = auth.socket;
    if (_socketRef != null) {
      _socketRef!.on('new_sos_request', _onSosRealtimeUpdate);
      _socketRef!.on('request_status_update', _onSosRealtimeUpdate);
      _socketRef!.on('donor_accepted_notification', _onSosRealtimeUpdate);
      _socketRef!.on('donation_confirmed', _onSosRealtimeUpdate);
      _socketRef!.on('patient_confirmation_updated', _onSosRealtimeUpdate);
    }
  }

  void _onSosRealtimeUpdate(dynamic _) {
    if (!mounted) return;
    fetchRequests();
    fetchDonorEligibility();
  }

  Future<void> fetchDonorEligibility() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (!auth.isDonor || auth.token.isEmpty) return;
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/donations/eligibility'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 5));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (!mounted) return;
        if (data['success'] == true && data['eligibility'] is Map) {
          setState(() {
            donorEligibility = Map<String, dynamic>.from(data['eligibility'] as Map);
            if (data['patientConfirmedCount'] != null) {
              patientConfirmedCount = int.tryParse(data['patientConfirmedCount'].toString()) ?? patientConfirmedCount;
            }
            if (data['pendingConfirmationsCount'] != null) {
              pendingConfirmationsCount = int.tryParse(data['pendingConfirmationsCount'].toString()) ?? pendingConfirmationsCount;
            }
          });
        }
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _sosRefreshTimer?.cancel();
    _socketRef?.off('new_sos_request', _onSosRealtimeUpdate);
    _socketRef?.off('request_status_update', _onSosRealtimeUpdate);
    _socketRef?.off('donor_accepted_notification', _onSosRealtimeUpdate);
    _socketRef?.off('donation_confirmed', _onSosRealtimeUpdate);
    _socketRef?.off('patient_confirmation_updated', _onSosRealtimeUpdate);
    super.dispose();
  }

  Future<void> fetchStats() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    try {
      final res = await http.get(Uri.parse('${auth.apiBaseUrl}/requests/stats'));
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (data['success'] == true && data['stats'] != null) {
        setState(() => dbStats = data['stats']);
      }
    } catch (e) {
      debugPrint('Error fetching db stats: $e');
    }
  }

  void _openRequestChatSheet(BuildContext context, String peerId, String peerName, String bloodGroup) {
    if (peerId.isEmpty) return;
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final chatCtrl = TextEditingController();
    final List<Map<String, dynamic>> messages = [];
    bool isLoadingMsgs = true;
    bool isSending = false;
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => StatefulBuilder(
        builder: (context, setModalState) {
          void loadHistory() async {
            try {
              final res = await http.get(
                Uri.parse('${auth.apiBaseUrl}/chat/$peerId'),
                headers: {'Authorization': 'Bearer ${auth.token}'},
              );
              final data = jsonDecode(res.body);
              if (res.statusCode == 200 && data['success'] == true && data['messages'] is List) {
                setModalState(() {
                  messages.clear();
                  for (final m in (data['messages'] as List<dynamic>)) {
                    final s = m['sender'];
                    final sId = (s is Map ? (s['_id'] ?? s['id']) : s).toString();
                    messages.add({
                      'isMe': sId == currentUserId,
                      'text': (m['text'] ?? '').toString(),
                    });
                  }
                  isLoadingMsgs = false;
                });
                return;
              }
            } catch (_) {}
            setModalState(() => isLoadingMsgs = false);
          }

          if (isLoadingMsgs && messages.isEmpty) {
            loadHistory();
          }

          Future<void> sendMsg() async {
            final text = chatCtrl.text.trim();
            if (text.isEmpty || isSending) return;
            setModalState(() => isSending = true);
            try {
              final res = await http.post(
                Uri.parse('${auth.apiBaseUrl}/chat/$peerId'),
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': 'Bearer ${auth.token}',
                },
                body: jsonEncode({'text': text}),
              );
              final data = jsonDecode(res.body);
              if (res.statusCode == 201 && data['success'] == true) {
                setModalState(() {
                  messages.add({'isMe': true, 'text': text});
                  chatCtrl.clear();
                });
              }
            } catch (_) {} finally {
              setModalState(() => isSending = false);
            }
          }

          return Padding(
            padding: EdgeInsets.only(left: 16, right: 16, top: 16, bottom: MediaQuery.of(context).viewInsets.bottom + 16),
            child: SizedBox(
              height: 440,
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('💬 Chat with $peerName ($bloodGroup)', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
                      IconButton(icon: const Icon(Icons.close, color: Colors.grey), onPressed: () => Navigator.of(ctx).pop()),
                    ],
                  ),
                  const Divider(color: Colors.white12),
                  Expanded(
                    child: isLoadingMsgs
                        ? const Center(child: CircularProgressIndicator(color: Color(0xFF8B5CF6)))
                        : messages.isEmpty
                            ? const Center(child: Text('No messages yet. Say hello!', style: TextStyle(color: Colors.grey)))
                            : ListView.builder(
                                itemCount: messages.length,
                                itemBuilder: (_, idx) {
                                  final m = messages[idx];
                                  final bool isMe = m['isMe'] == true;
                                  return Align(
                                    alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                                    child: Container(
                                      margin: const EdgeInsets.symmetric(vertical: 4),
                                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                      decoration: BoxDecoration(
                                        color: isMe ? const Color(0xFF8B5CF6) : const Color(0xFF1E293B),
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                      child: Text(m['text'] ?? '', style: const TextStyle(color: Colors.white, fontSize: 13)),
                                    ),
                                  );
                                },
                              ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: chatCtrl,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            hintText: 'Type message...',
                            hintStyle: const TextStyle(color: Colors.grey),
                            filled: true,
                            fillColor: const Color(0xFF0A0C10),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF8B5CF6), foregroundColor: Colors.white),
                        onPressed: isSending ? null : sendMsg,
                        child: const Icon(Icons.send, size: 18),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> fetchRequests() async {
    setState(() => isLoading = true);
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/requests/active?sosOnly=true'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (data['success'] == true && data['requests'] != null) {
        final List<dynamic> raw = data['requests'];
        final seenIds = <String>{};
        final List<Map<String, dynamic>> uniqueSos = [];
        final DateTime now = DateTime.now();

        for (final r in raw) {
          if (r is! Map) continue;
          final rMap = Map<String, dynamic>.from(r);
          final norm = normalizeBloodRequestMap(rMap, currentUserId, auth.userLat, auth.userLon);
          final String id = (norm['id'] ?? '').toString();
          if (id.isEmpty || seenIds.contains(id)) continue;

          // Enforce strict Active SOS board rules: only genuine active non-expired SOS requests
          if (norm['isSOS'] != true) continue;
          final String status = (norm['status'] ?? 'Pending').toString();
          if (status != 'Pending' && status != 'Accepted') continue;

          final String expStr = (norm['sosExpiresAt'] ?? '').toString();
          if (expStr.isNotEmpty) {
            final expDt = DateTime.tryParse(expStr);
            if (expDt != null && expDt.isBefore(now)) continue;
          }

          final String reqOwnerId = (norm['requesterId'] ?? '').toString();
          if (auth.isDonor) {
            if (currentUserId.isNotEmpty && reqOwnerId == currentUserId) continue;
          } else {
            if (currentUserId.isNotEmpty && reqOwnerId != currentUserId) continue;
          }

          seenIds.add(id);
          uniqueSos.add(norm);
        }

        uniqueSos.sort((a, b) => (a['distance'] as double).compareTo(b['distance'] as double));
        setState(() => activeRequests = uniqueSos);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        activeRequests = [];
      });
    } finally {
      if (mounted) setState(() => isLoading = false);
    }
  }

  Future<void> _acceptSosRequest(Map<String, dynamic> req) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    final String reqId = (req['id'] ?? '').toString();
    final String requesterId = (req['requesterId'] ?? '').toString();
    final String targetDonorId = (req['targetDonorId'] ?? '').toString();

    if (!auth.isDonor || reqId.isEmpty) return;
    if (currentUserId.isNotEmpty && requesterId == currentUserId) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Forbidden: Donors cannot accept their own blood requests.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    try {
      final bool hasTarget = targetDonorId.isNotEmpty;
      final Uri uri = hasTarget
          ? Uri.parse('${auth.apiBaseUrl}/requests/$reqId/donor-respond')
          : Uri.parse('${auth.apiBaseUrl}/requests/$reqId/accept');
      final res = await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: hasTarget ? jsonEncode({'action': 'accept'}) : null,
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        auth.addPoints(100);
        setState(() {
          req['status'] = 'Accepted';
          req['acceptedDonorId'] = currentUserId;
          req['isAcceptedByMe'] = true;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('🎉 Emergency SOS accepted! Requester notified.'),
            backgroundColor: Color(0xFF10B981),
          ),
        );
        fetchRequests();
        if (mounted) {
          await auth.startLiveLocationSharing(context);
        }
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((data['message'] ?? 'Unable to accept SOS request.').toString()),
            backgroundColor: const Color(0xFFDC2626),
          ),
        );
        fetchRequests();
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Network error accepting SOS request.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
    }
  }

  Future<void> runE2ESimulation() async {
    setState(() => isSimulatingBtn = true);
    final auth = Provider.of<AuthProvider>(context, listen: false);
    
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/requests/simulate'),
        headers: {'Content-Type': 'application/json'}
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (data['success'] == true) {
        auth.startSimulation(data['requestId'], data['donor']);
        // Redirect to SosMap tab (index 1)
        MainDashboard.of(context)?.changeTab(1);
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to load data. Please check your connection and try again.')),
      );
    } finally {
      if (mounted) setState(() => isSimulatingBtn = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    final name = auth.user?['name'] ?? 'Person A';
    final blood = auth.user?['bloodGroup'] ?? 'O+';
    final userRole = auth.role;
    final isDonor = auth.isDonor;
    final isUser = auth.isUser;

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            OfficialLifeLinkLogo(size: 28, padding: 2, borderRadius: 6),
            SizedBox(width: 10),
            Text('LifeLink AI'),
          ],
        ),
        actions: [
          IconButton(onPressed: fetchRequests, icon: const Icon(Icons.refresh)),
          IconButton(onPressed: () => auth.logout(), icon: const Icon(Icons.logout)),
        ],
      ),
      body: SingleChildScrollView(
        child: Column(
          children: [
            // Welcome Header Panel (Red Gradient)
            Container(
              margin: const EdgeInsets.all(16),
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFFB91C1C), Color(0xFFEA580C)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Good Morning, $name',
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.white),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Connecting Blood, Saving Lives • Location: Hyderabad',
                          style: TextStyle(fontSize: 12, color: Colors.white70),
                        )
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  CircleAvatar(
                    radius: 28,
                    backgroundColor: Colors.white,
                    child: Text(
                      blood,
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Color(0xFFB91C1C)),
                    ),
                  )
                ],
              ),
            ),

            // 1. BLOOD SECTION — ROLE-ACTION CARDS
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(
                children: [
                  // For User role: Show Request Blood Card
                  if (isUser)
                    Card(
                      elevation: 4,
                      color: const Color(0xFF121620),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: const Color(0xFFFF3E3E).withOpacity(0.3), width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20.0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFFF3E3E).withOpacity(0.15),
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: const Text('🩸', style: TextStyle(fontSize: 24)),
                                ),
                                const SizedBox(width: 14),
                                const Text(
                                  'Request Blood',
                                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: Colors.white),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              'Create a blood request by providing required patient and blood details.',
                              style: TextStyle(fontSize: 13, color: Color(0xFF9CA3AF)),
                            ),
                            const SizedBox(height: 16),
                            SizedBox(
                              width: double.infinity,
                              height: 46,
                              child: ElevatedButton(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFFFF3E3E),
                                  foregroundColor: Colors.white,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                ),
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(builder: (_) => const BloodRequestFormScreen()),
                                  );
                                },
                                child: const Text(
                                  'Request Blood',
                                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                  // For Donor role: Show Donate Blood Card
                  if (isDonor)
                    Card(
                      elevation: 4,
                      color: const Color(0xFF121620),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: const Color(0xFF10B981).withOpacity(0.3), width: 1),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20.0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF10B981).withOpacity(0.15),
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: const Text('💖', style: TextStyle(fontSize: 24)),
                                ),
                                const SizedBox(width: 14),
                                const Text(
                                  'Donate Blood',
                                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: Colors.white),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              'Save lives by registering your availability to donate blood.',
                              style: TextStyle(fontSize: 13, color: Color(0xFF9CA3AF)),
                            ),
                            const SizedBox(height: 16),
                            SizedBox(
                              width: double.infinity,
                              height: 46,
                              child: ElevatedButton(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFF10B981),
                                  foregroundColor: Colors.white,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                ),
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(builder: (_) => const DonateBloodScreen()),
                                  );
                                },
                                child: const Text(
                                  'Donate Blood',
                                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                                ),
                              ),
                            ),
                            const SizedBox(height: 14),
                            buildDonorConfirmationStatsCard(
                              confirmedCount: patientConfirmedCount,
                              pendingCount: pendingConfirmationsCount,
                              eligibility: donorEligibility,
                            ),
                            if (donorEligibility != null) ...[
                              const SizedBox(height: 12),
                              buildDonorEligibilitySummaryCard(
                                eligibility: donorEligibility,
                                compact: true,
                                onViewHistory: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(builder: (_) => const DonateBloodScreen()),
                                  ).then((_) => fetchDonorEligibility());
                                },
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),

            // End-to-End Persona Test Scenario Runner Card (Yellow Card)
            Container(
              margin: const EdgeInsets.all(16),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF9C3).withOpacity(0.08),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFEAB308).withOpacity(0.3)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEAB308).withOpacity(0.15),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Icon(Icons.sync_alt, color: Color(0xFFEAB308)),
                      ),
                      const SizedBox(width: 12),
                      const Text(
                        'E2E Test Scenario Simulation',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFFFEF08A)),
                      )
                    ],
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Automates Person A requesting blood, matches a donor, triggers acceptance, confirms collection and updates certificate credentials.',
                    style: TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFEA580C),
                      minimumSize: const Size.fromHeight(42),
                    ),
                    onPressed: isSimulatingBtn ? null : runE2ESimulation,
                    child: Text(
                      isSimulatingBtn ? 'Starting Simulation...' : 'Run Simulation →',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                  )
                ],
              ),
            ),

            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    isDonor ? 'Active SOS Request Board' : 'My Active SOS Requests',
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  if (activeRequests.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFF3E3E).withOpacity(0.2),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFFF3E3E).withOpacity(0.5)),
                      ),
                      child: Text(
                        '${activeRequests.length} Live SOS',
                        style: const TextStyle(color: Colors.redAccent, fontSize: 11, fontWeight: FontWeight.bold),
                      ),
                    ),
                ],
              ),
            ),

            isLoading
                ? const Padding(
                    padding: EdgeInsets.all(24.0),
                    child: Center(child: Text('Loading data...', style: TextStyle(color: Colors.grey))),
                  )
                : activeRequests.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(24.0),
                        child: Center(
                          child: Text(
                            isDonor
                                ? 'No active SOS emergency requests from nearby users right now.'
                                : 'No active SOS emergency requests. Tap SOS in the top bar if emergency blood is needed.',
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.grey, fontSize: 13),
                          ),
                        ),
                      )
                    : ListView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: activeRequests.length,
                        itemBuilder: (context, index) {
                          final req = activeRequests[index];
                          final String status = (req['status'] ?? 'Pending').toString();
                          final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
                          final String acceptedDonorId = (req['acceptedDonorId'] ?? '').toString();
                          final String acceptedDonorName = (req['acceptedDonorName'] ?? '').toString();
                          final String acceptedDonorBlood = (req['acceptedDonorBloodGroup'] ?? '').toString();
                          final bool isAccepted = status == 'Accepted' && acceptedDonorId.isNotEmpty;
                          final bool canAcceptSos = isDonor &&
                              status == 'Pending' &&
                              acceptedDonorId.isEmpty &&
                              (req['requesterId'] ?? '').toString() != currentUserId &&
                              ((req['targetDonorId'] ?? '').toString().isEmpty ||
                                  req['targetDonorId'].toString() == currentUserId);

                          return Card(
                            color: const Color(0xFF231116),
                            margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                              side: BorderSide(color: const Color(0xFFFF3E3E).withOpacity(0.45)),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      CircleAvatar(
                                        backgroundColor: const Color(0xFFFF3E3E),
                                        child: Text(
                                          (req['bloodGroup'] ?? 'O+').toString(),
                                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Row(
                                              children: [
                                                Container(
                                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                  decoration: BoxDecoration(
                                                    color: const Color(0xFFFF3E3E),
                                                    borderRadius: BorderRadius.circular(4),
                                                  ),
                                                  child: const Text(
                                                    'EMERGENCY SOS',
                                                    style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
                                                  ),
                                                ),
                                                const SizedBox(width: 6),
                                                Container(
                                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                  decoration: BoxDecoration(
                                                    color: isAccepted ? Colors.green.withOpacity(0.25) : Colors.orange.withOpacity(0.25),
                                                    borderRadius: BorderRadius.circular(4),
                                                  ),
                                                  child: Text(
                                                    status,
                                                    style: TextStyle(
                                                      color: isAccepted ? Colors.greenAccent : Colors.orangeAccent,
                                                      fontSize: 10,
                                                      fontWeight: FontWeight.bold,
                                                    ),
                                                  ),
                                                ),
                                              ],
                                            ),
                                            const SizedBox(height: 4),
                                            Text(
                                              isDonor
                                                  ? 'Requester: ${req['requesterName'] ?? req['patientName'] ?? 'Patient'} • ${req['unitsRequired']} Units'
                                                  : 'Patient: ${req['patientName'] ?? 'Emergency Patient'} • ${req['unitsRequired']} Units',
                                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              '📍 ${req['locationName'] ?? req['hospitalName']}${req['distance'] is num ? ' • ${req['distance']} km away' : ''}',
                                              style: const TextStyle(color: Colors.white70, fontSize: 12),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                  if (isAccepted && acceptedDonorName.isNotEmpty) ...[
                                    const SizedBox(height: 8),
                                    Text(
                                      isDonor
                                          ? (req['isAcceptedByMe'] == true
                                              ? '✅ Accepted by you'
                                              : '🤝 Accepted by $acceptedDonorName')
                                          : '🤝 Assigned Donor: $acceptedDonorName${acceptedDonorBlood.isNotEmpty ? ' ($acceptedDonorBlood)' : ''}',
                                      style: const TextStyle(color: Colors.greenAccent, fontSize: 12, fontWeight: FontWeight.bold),
                                    ),
                                  ],
                                  const SizedBox(height: 10),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      OutlinedButton.icon(
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: Colors.white,
                                          side: const BorderSide(color: Colors.white24),
                                        ),
                                        onPressed: () => showBloodRequestPreviewModal(
                                          context,
                                          req,
                                          onAcceptHelp: canAcceptSos ? () => _acceptSosRequest(req) : null,
                                          onTrackRequest: () {
                                            showModalBottomSheet(
                                              context: context,
                                              backgroundColor: const Color(0xFF121620),
                                              isScrollControlled: true,
                                              shape: const RoundedRectangleBorder(
                                                borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                                              ),
                                              builder: (_) => _TrackDonorLiveSheet(requestSummary: req),
                                            );
                                          },
                                        ),
                                        icon: const Icon(Icons.info_outline, size: 16),
                                        label: const Text('View Details'),
                                      ),
                                      if (isDonor && canAcceptSos)
                                        ElevatedButton.icon(
                                          style: ElevatedButton.styleFrom(
                                            backgroundColor: const Color(0xFFFF3E3E),
                                            foregroundColor: Colors.white,
                                          ),
                                          onPressed: () => _acceptSosRequest(req),
                                          icon: const Icon(Icons.favorite, size: 16),
                                          label: const Text('I Can Help'),
                                        ),
                                      if (!isDonor)
                                        OutlinedButton.icon(
                                          style: OutlinedButton.styleFrom(
                                            foregroundColor: const Color(0xFF00D2FF),
                                            side: const BorderSide(color: Color(0xFF00D2FF)),
                                          ),
                                          onPressed: () {
                                            showModalBottomSheet(
                                              context: context,
                                              backgroundColor: const Color(0xFF121620),
                                              isScrollControlled: true,
                                              shape: const RoundedRectangleBorder(
                                                borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                                              ),
                                              builder: (_) => _TrackDonorLiveSheet(requestSummary: req),
                                            );
                                          },
                                          icon: const Icon(Icons.location_searching, size: 16),
                                          label: const Text('Track Donor'),
                                        ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _buildActionCard(
    BuildContext context,
    String title,
    String subtitle,
    Color bg,
    IconData icon,
    VoidCallback onTap,
  ) {
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            Icon(icon, size: 36, color: Colors.white),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Colors.white),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: const TextStyle(fontSize: 10, color: Colors.white70),
                  ),
                ],
              ),
            )
          ],
        ),
      ),
    );
  }
}

// 2. SOS Tab: Integrates standard radar scanning AND active simulation tracking pipeline
// 2. Request Blood Screen: Dedicated form to create emergency blood requests
class SosTab extends StatefulWidget {
  const SosTab({super.key});

  @override
  State<SosTab> createState() => _SosTabState();
}

class _SosTabState extends State<SosTab> {
  String selectedBlood = 'O+';
  String selectedUrgency = 'Critical';
  final patientController = TextEditingController();
  final unitsController = TextEditingController(text: '1');
  final hospitalController = TextEditingController();
  final phoneController = TextEditingController();
  bool isSubmitting = false;
  String? _activeSubmissionId;
  double? hospLat;
  double? hospLon;
  String resolvedHospLabel = '';
  bool isLocatingHosp = false;

  @override
  void dispose() {
    patientController.dispose();
    unitsController.dispose();
    hospitalController.dispose();
    phoneController.dispose();
    super.dispose();
  }

  Future<void> _locateSosHospital() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final q = hospitalController.text.trim();
    if (q.length < 2 || isLocatingHosp) return;
    setState(() => isLocatingHosp = true);
    final matches = await auth.geocodeHospital(q, biasLat: auth.userLat, biasLon: auth.userLon);
    if (!mounted) return;
    setState(() {
      isLocatingHosp = false;
      if (matches.isNotEmpty) {
        hospLat = (matches.first['lat'] as num).toDouble();
        hospLon = (matches.first['lon'] as num).toDouble();
        resolvedHospLabel = (matches.first['name'] ?? q).toString();
      }
    });
  }

  Future<void> _confirmAndSubmitSos() async {
    if (isSubmitting) return;
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.userLat == 0.0 && auth.userLon == 0.0) {
      await auth.updateRequesterLiveLocation(context);
      if (!mounted) return;
    }

    final String hospText = hospitalController.text.trim().isEmpty
        ? (auth.userAddress.isNotEmpty ? auth.userAddress : 'Emergency Hospital')
        : hospitalController.text.trim();
    final String patText = patientController.text.trim().isEmpty
        ? (auth.user?['name'] ?? 'Emergency Patient').toString()
        : patientController.text.trim();
    final String unitsText = unitsController.text.trim().isEmpty ? '1' : unitsController.text.trim();

    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF121620),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.sos, color: Color(0xFFFF3E3E)),
            SizedBox(width: 8),
            Expanded(
              child: Text(
                'Confirm Emergency SOS?',
                style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
        content: Text(
          'Activate Emergency SOS Blood Request for $patText?\n\n'
          '• Blood Group: $selectedBlood ($unitsText unit(s))\n'
          '• Hospital: $hospText\n'
          '• Priority: $selectedUrgency (SOS Alert)\n'
          '• GPS: ${auth.userLat.toStringAsFixed(4)}, ${auth.userLon.toStringAsFixed(4)}\n\n'
          'This will notify compatible nearby blood donors immediately.',
          style: const TextStyle(color: Colors.white70, fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel', style: TextStyle(color: Colors.grey)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E), foregroundColor: Colors.white),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Activate SOS'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      await submitBloodRequest();
    }
  }

  Future<void> submitBloodRequest() async {
    if (isSubmitting) return;
    setState(() => isSubmitting = true);

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final hospText = hospitalController.text.trim();
    if (hospLat == null && hospText.length >= 3) {
      final matches = await auth.geocodeHospital(hospText, biasLat: auth.userLat, biasLon: auth.userLon);
      if (matches.isNotEmpty) {
        hospLat = (matches.first['lat'] as num).toDouble();
        hospLon = (matches.first['lon'] as num).toDouble();
        resolvedHospLabel = (matches.first['name'] ?? hospText).toString();
      }
    }
    if (!mounted) return;

    _activeSubmissionId ??= 'sos-${DateTime.now().microsecondsSinceEpoch}';
    final double targetHospLat = hospLat ?? auth.userLat;
    final double targetHospLon = hospLon ?? auth.userLon;
    final body = {
      'patientName': patientController.text.trim().isEmpty ? (auth.user?['name'] ?? 'Emergency Patient') : patientController.text.trim(),
      'bloodGroup': selectedBlood,
      'unitsRequired': int.tryParse(unitsController.text) ?? 1,
      'hospitalName': hospText.isEmpty ? (auth.userAddress.isNotEmpty ? auth.userAddress : 'Emergency Hospital') : hospText,
      if (resolvedHospLabel.isNotEmpty) 'hospitalAddress': resolvedHospLabel,
      'contactPhone': phoneController.text.trim().isEmpty ? (auth.user?['phone'] ?? '+91 98765 43210') : phoneController.text.trim(),
      'urgency': selectedUrgency,
      'isSOS': true,
      'submissionId': _activeSubmissionId,
      if (targetHospLat != 0.0 || targetHospLon != 0.0) 'coordinates': [targetHospLon, targetHospLat],
      if (hospLat != null && hospLon != null) 'hospitalCoordinates': [hospLon, hospLat],
      if (auth.userLat != 0.0 || auth.userLon != 0.0) ...{
        'requesterLocation': {
          'coordinates': [auth.userLon, auth.userLat],
          'source': 'GPS',
        },
        'requesterLocationConsent': true,
      },
    };

    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/requests/create'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode(body),
      ).timeout(const Duration(seconds: 10));

      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (data['success'] == true) {
        _activeSubmissionId = null;
        showDialog(
          context: context,
          builder: (ctx) => AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            backgroundColor: const Color(0xFF1E293B),
            title: const Row(
              children: [
                Icon(Icons.check_circle, color: Color(0xFF10B981), size: 28),
                SizedBox(width: 8),
                Text('Request Sent!', style: TextStyle(color: Colors.white, fontSize: 18)),
              ],
            ),
            content: Text(
              'Emergency Blood Request for ${body['patientName']} (${selectedBlood}) has been created successfully!\n\nNearby donors and partner hospitals have been alerted.',
              style: const TextStyle(color: Colors.grey, fontSize: 14),
            ),
            actions: [
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFFF3E3E),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                onPressed: () {
                  Navigator.of(ctx).pop();
                  patientController.clear();
                  phoneController.clear();
                  hospitalController.clear();
                  setState(() {
                    hospLat = null;
                    hospLon = null;
                    resolvedHospLabel = '';
                  });
                },
                child: const Text('OK', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
              )
            ],
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(data['message'] ?? 'Failed to submit request')),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Connection Error: Unable to submit request. Check server at ${auth.apiBaseUrl}.')),
      );
    } finally {
      if (mounted) setState(() => isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);

    // If active simulation pipeline is running, render Request Tracking layout
    if (auth.isSimulating) {
      final stepsList = ['Pending', 'AI Matching', 'Donors Notified', 'Accepted', 'Collected', 'Completed'];
      final currentIdx = stepsList.indexOf(auth.simStatus);

      return Scaffold(
        appBar: AppBar(
          title: Text('Tracking: ${auth.simRequestId}'),
          actions: [
            TextButton(
              onPressed: () => auth.resetSimulation(),
              child: const Text('Reset', style: TextStyle(color: Colors.white)),
            )
          ],
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            children: [
              Card(
                color: const Color(0xFF1E293B),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Current Status: ${auth.simStatus}',
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF10B981)),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        auth.simMessage,
                        style: const TextStyle(fontSize: 12, color: Colors.grey),
                      ),
                      const SizedBox(height: 16),
                      for (int i = 0; i < stepsList.length; i++) ...[
                        Row(
                          children: [
                            Icon(
                              i <= currentIdx ? Icons.check_circle : Icons.radio_button_off,
                              color: i == currentIdx ? Colors.tealAccent : i < currentIdx ? Colors.green : Colors.grey,
                              size: 20,
                            ),
                            const SizedBox(width: 12),
                            Text(
                              stepsList[i],
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: i == currentIdx ? FontWeight.bold : FontWeight.normal,
                                color: i <= currentIdx ? Colors.white : Colors.grey,
                              ),
                            )
                          ],
                        ),
                        if (i < stepsList.length - 1)
                          Container(
                            margin: const EdgeInsets.only(left: 9),
                            height: 16,
                            width: 2,
                            color: i < currentIdx ? Colors.green : Colors.grey.withOpacity(0.5),
                          )
                      ]
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('🔺 Request Emergency Blood'),
        backgroundColor: const Color(0xFF121620),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20.0),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header Banner
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [Color(0xFFB91C1C), Color(0xFF991B1B)],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(16),
                    boxShadow: [
                      BoxShadow(
                        color: const Color(0xFFB91C1C).withOpacity(0.3),
                        blurRadius: 12,
                        offset: const Offset(0, 4),
                      )
                    ],
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.white.withOpacity(0.15),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(Icons.water_drop, color: Colors.white, size: 32),
                      ),
                      const SizedBox(width: 14),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Request Emergency Blood',
                              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.white),
                            ),
                            SizedBox(height: 4),
                            Text(
                              'Submit details below to alert registered donors and partner hospitals instantly.',
                              style: TextStyle(fontSize: 12, color: Colors.white70),
                            ),
                          ],
                        ),
                      )
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // Dedicated Form Card
                Card(
                  color: const Color(0xFF121620),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: BorderSide(color: Colors.white.withOpacity(0.08)),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(20.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        TextField(
                          controller: patientController,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Patient Name',
                            hintText: 'e.g. John Doe',
                            prefixIcon: const Icon(Icons.person_outline, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        Row(
                          children: [
                            Expanded(
                              flex: 3,
                              child: DropdownButtonFormField<String>(
                                value: selectedBlood,
                                dropdownColor: const Color(0xFF1E2430),
                                style: const TextStyle(color: Colors.white),
                                decoration: InputDecoration(
                                  labelText: 'Blood Group',
                                  prefixIcon: const Icon(Icons.bloodtype_outlined, color: Colors.grey),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                ),
                                items: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                                    .map((bg) => DropdownMenuItem(value: bg, child: Text(bg)))
                                    .toList(),
                                onChanged: (val) => setState(() => selectedBlood = val!),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              flex: 2,
                              child: TextField(
                                controller: unitsController,
                                keyboardType: TextInputType.number,
                                style: const TextStyle(color: Colors.white),
                                decoration: InputDecoration(
                                  labelText: 'Units',
                                  prefixIcon: const Icon(Icons.format_list_numbered, color: Colors.grey),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: hospitalController,
                          style: const TextStyle(color: Colors.white),
                          onChanged: (_) {
                            if (hospLat != null) {
                              setState(() {
                                hospLat = null;
                                hospLon = null;
                                resolvedHospLabel = '';
                              });
                            }
                          },
                          decoration: InputDecoration(
                            labelText: 'Hospital Name / Address',
                            hintText: 'e.g. Apollo Hospital, Greams Road, Chennai',
                            prefixIcon: const Icon(Icons.local_hospital_outlined, color: Colors.grey),
                            suffixIcon: IconButton(
                              tooltip: 'Locate Hospital GPS',
                              icon: isLocatingHosp
                                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                  : const Icon(Icons.search, color: Color(0xFF00D2FF)),
                              onPressed: isLocatingHosp ? null : _locateSosHospital,
                            ),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        if (hospLat != null && hospLon != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Text(
                              '🏥 Hospital GPS: ${hospLat!.toStringAsFixed(4)}, ${hospLon!.toStringAsFixed(4)}${resolvedHospLabel.isNotEmpty ? ' • ${resolvedHospLabel.split(',').take(2).join(', ')}' : ''}',
                              style: const TextStyle(color: Colors.cyanAccent, fontSize: 11),
                            ),
                          ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: phoneController,
                          keyboardType: TextInputType.phone,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Contact Phone Number',
                            hintText: '+91 98765 43210',
                            prefixIcon: const Icon(Icons.phone_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 14),
                        DropdownButtonFormField<String>(
                          value: selectedUrgency,
                          dropdownColor: const Color(0xFF1E2430),
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            labelText: 'Urgency Level',
                            prefixIcon: const Icon(Icons.warning_amber_outlined, color: Colors.grey),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          items: ['Normal', 'High', 'Critical']
                              .map((u) => DropdownMenuItem(
                                    value: u,
                                    child: Text(
                                      u,
                                      style: TextStyle(
                                        color: u == 'Critical'
                                            ? Colors.redAccent
                                            : u == 'High'
                                                ? Colors.orangeAccent
                                                : Colors.white,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ))
                              .toList(),
                          onChanged: (val) => setState(() => selectedUrgency = val!),
                        ),
                        const SizedBox(height: 16),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF10B981).withOpacity(0.1),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFF10B981).withOpacity(0.3)),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.gps_fixed, color: Color(0xFF10B981), size: 20),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'GPS Fix: ${auth.userLat.toStringAsFixed(4)}, ${auth.userLon.toStringAsFixed(4)} (${auth.userAddress})',
                                  style: const TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.bold),
                                ),
                              ),
                              IconButton(
                                tooltip: 'Refresh Requester GPS',
                                icon: const Icon(Icons.refresh, color: Color(0xFF00D2FF), size: 20),
                                onPressed: () => auth.updateRequesterLiveLocation(context),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          height: 50,
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFFF3E3E),
                              foregroundColor: Colors.white,
                              elevation: 4,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            onPressed: isSubmitting ? null : _confirmAndSubmitSos,
                            child: isSubmitting
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.5),
                                  )
                                : const Text(
                                    'SUBMIT BLOOD REQUEST NOW',
                                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, letterSpacing: 0.5),
                                  ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// Custom Painter to paint radar sweep and donor pins
class RadarPainter extends CustomPainter {
  final double angle;
  final List<Map<String, dynamic>> donors;

  RadarPainter(this.angle, this.donors);

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.width / 2;

    // Draw dark grid rings
    final paintRing = Paint()
      ..color = const Color(0xFF334155)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.0;

    canvas.drawCircle(center, radius, paintRing);
    canvas.drawCircle(center, radius * 0.66, paintRing);
    canvas.drawCircle(center, radius * 0.33, paintRing);

    // Draw cross lines
    canvas.drawLine(Offset(center.dx - radius, center.dy), Offset(center.dx + radius, center.dy), paintRing);
    canvas.drawLine(Offset(center.dx, center.dy - radius), Offset(center.dx, center.dy + radius), paintRing);

    // Draw sweeping gradient sector
    final paintSweep = Paint()
      ..shader = SweepGradient(
        colors: [
          Colors.red.withOpacity(0.0),
          Colors.red.withOpacity(0.35),
          Colors.red.withOpacity(0.0),
        ],
        stops: const [0.0, 0.5, 1.0],
        transform: GradientRotation(angle),
      ).createShader(Rect.fromCircle(center: center, radius: radius));

    canvas.drawCircle(center, radius, paintSweep);

    // Center hospital beacon
    final paintBeacon = Paint()
      ..color = const Color(0xFF00D2FF)
      ..style = PaintingStyle.fill;
    canvas.drawCircle(center, 5, paintBeacon);
    
    // Outer glowing ring
    canvas.drawCircle(
      center, 
      10, 
      Paint()
        ..color = const Color(0xFF00D2FF).withOpacity(0.3)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5
    );

    // Compatible donor targets
    final paintDonor = Paint()
      ..color = const Color(0xFFFF3E3E)
      ..style = PaintingStyle.fill;

    for (var d in donors) {
      final double dx = center.dx + d['x'] * radius;
      final double dy = center.dy + d['y'] * radius;
      canvas.drawCircle(Offset(dx, dy), 5, paintDonor);
      
      canvas.drawCircle(
        Offset(dx, dy), 
        9, 
        Paint()
          ..color = const Color(0xFFFF3E3E).withOpacity(0.3)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.0
      );
    }
  }

  @override
  bool shouldRepaint(covariant RadarPainter oldDelegate) => true;
}

// 3. AI Chat Bot Tab
class ChatTab extends StatefulWidget {
  const ChatTab({super.key});

  @override
  State<ChatTab> createState() => _ChatTabState();
}

class _ChatTabState extends State<ChatTab> {
  final chatController = TextEditingController();
  final scrollController = ScrollController();
  final List<Map<String, dynamic>> messages = [];
  List<Map<String, dynamic>> conversations = [];
  String? activeConversationId;
  bool isSending = false;
  bool isLoadingHistory = false;
  String? errorMessage;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadConversations();
    });
  }

  @override
  void dispose() {
    chatController.dispose();
    scrollController.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (scrollController.hasClients) {
        scrollController.animateTo(
          scrollController.position.maxScrollExtent + 120,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _loadConversations() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.token.isEmpty) return;
    setState(() => isLoadingHistory = true);
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/ai/conversations'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 10));
      if (!mounted) return;
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data['success'] == true && data['conversations'] is List) {
          setState(() {
            conversations = List<Map<String, dynamic>>.from(
              (data['conversations'] as List).map((e) => Map<String, dynamic>.from(e as Map)),
            );
          });
        }
      }
    } catch (_) {
      // Leave current state usable
    } finally {
      if (mounted) setState(() => isLoadingHistory = false);
    }
  }

  Future<void> _openConversation(String convId) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.token.isEmpty || isSending) return;
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/ai/conversations/$convId'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 10));
      if (!mounted) return;
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true && data['conversation'] is Map) {
        final conv = Map<String, dynamic>.from(data['conversation'] as Map);
        final rawMsgs = conv['messages'] is List ? conv['messages'] as List : [];
        setState(() {
          activeConversationId = (conv['id'] ?? conv['_id'] ?? '').toString();
          errorMessage = null;
          messages
            ..clear()
            ..addAll(rawMsgs.map((m) => Map<String, dynamic>.from(m as Map)));
        });
        _scrollToBottom();
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => errorMessage = 'Unable to load selected conversation.');
    }
  }

  Future<void> _deleteConversation(String convId) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.token.isEmpty) return;
    try {
      final res = await http.delete(
        Uri.parse('${auth.apiBaseUrl}/ai/conversations/$convId'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 10));
      if (!mounted) return;
      if (res.statusCode == 200) {
        setState(() {
          conversations.removeWhere((c) => (c['id'] ?? c['_id']).toString() == convId);
          if (activeConversationId == convId) {
            activeConversationId = null;
            messages.clear();
          }
        });
      }
    } catch (_) {}
  }

  void _startNewChat() {
    if (isSending) return;
    setState(() {
      activeConversationId = null;
      messages.clear();
      errorMessage = null;
    });
  }

  void _showHistorySheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Saved AI Chats', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                      TextButton.icon(
                        onPressed: () {
                          Navigator.pop(ctx);
                          _startNewChat();
                        },
                        icon: const Icon(Icons.add, size: 18, color: Color(0xFF00D2FF)),
                        label: const Text('New Chat', style: TextStyle(color: Color(0xFF00D2FF))),
                      ),
                    ],
                  ),
                  const Divider(color: Colors.white10),
                  if (conversations.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 24),
                      child: Text('No saved conversations yet.', style: TextStyle(color: Colors.grey)),
                    )
                  else
                    Flexible(
                      child: ListView.builder(
                        shrinkWrap: true,
                        itemCount: conversations.length,
                        itemBuilder: (_, idx) {
                          final conv = conversations[idx];
                          final cid = (conv['id'] ?? conv['_id'] ?? '').toString();
                          return ListTile(
                            title: Text(
                              (conv['title'] ?? 'New Conversation').toString(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            subtitle: Text(
                              '${conv['messageCount'] ?? 0} messages',
                              style: const TextStyle(fontSize: 11, color: Colors.grey),
                            ),
                            onTap: () {
                              Navigator.pop(ctx);
                              _openConversation(cid);
                            },
                            trailing: IconButton(
                              icon: const Icon(Icons.delete_outline, color: Colors.redAccent, size: 20),
                              onPressed: () async {
                                await _deleteConversation(cid);
                                setSheetState(() {});
                              },
                            ),
                          );
                        },
                      ),
                    ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Future<void> send([String? presetText]) async {
    final text = (presetText ?? chatController.text).trim();
    if (text.isEmpty || isSending) return;

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final optimisticId = 'temp-${DateTime.now().millisecondsSinceEpoch}';

    setState(() {
      errorMessage = null;
      isSending = true;
      messages.add({'id': optimisticId, 'role': 'user', 'content': text});
      if (presetText == null) chatController.clear();
    });
    _scrollToBottom();

    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/ai/chat'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode({
          'message': text,
          if (activeConversationId != null && activeConversationId!.isNotEmpty)
            'conversationId': activeConversationId,
        }),
      ).timeout(const Duration(seconds: 60));

      if (!mounted) return;
      Map<String, dynamic> data = {};
      if (res.body.isNotEmpty) {
        try {
          final decoded = jsonDecode(res.body);
          if (decoded is Map) {
            data = Map<String, dynamic>.from(decoded);
          }
        } catch (_) {
          data = {};
        }
      }
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true && data['conversation'] is Map) {
        final conv = Map<String, dynamic>.from(data['conversation'] as Map);
        final rawMsgs = conv['messages'] is List ? conv['messages'] as List : [];
        setState(() {
          activeConversationId = (conv['id'] ?? conv['_id'] ?? '').toString();
          messages
            ..clear()
            ..addAll(rawMsgs.map((m) => Map<String, dynamic>.from(m as Map)));
        });
        _loadConversations();
        _scrollToBottom();
      } else {
        setState(() {
          messages.removeWhere((m) => m['id'] == optimisticId);
          errorMessage = (data['message'] ?? 'AI service error (${res.statusCode}).').toString();
        });
      }
    } on TimeoutException {
      if (!mounted) return;
      setState(() {
        messages.removeWhere((m) => m['id'] == optimisticId);
        errorMessage = 'The AI assistant took too long to respond. Please try again in a moment.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        messages.removeWhere((m) => m['id'] == optimisticId);
        errorMessage = 'Unable to connect to the AI service (${auth.apiBaseUrl}). Please verify connection and backend server.';
      });
    } finally {
      if (mounted) {
        setState(() => isSending = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        backgroundColor: const Color(0xFF121620),
        title: const Text('🤖 AI Health Assistant'),
        actions: [
          IconButton(
            tooltip: 'Chat History',
            icon: const Icon(Icons.history),
            onPressed: _showHistorySheet,
          ),
          IconButton(
            tooltip: 'New Chat',
            icon: const Icon(Icons.add_comment_outlined, color: Color(0xFF00D2FF)),
            onPressed: _startNewChat,
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            color: const Color(0xFFFF3E3E).withOpacity(0.1),
            child: const Text(
              '⚕️ Educational info only — not medical diagnosis or prescriptions. Call emergency services (108/112/911) for urgent symptoms.',
              style: TextStyle(fontSize: 11, color: Color(0xFFFCA5A5)),
            ),
          ),
          Expanded(
            child: messages.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.smart_toy_outlined, size: 42, color: Color(0xFF00D2FF)),
                          const SizedBox(height: 10),
                          const Text(
                            'Ask LifeLink AI anything',
                            style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 6),
                          const Text(
                            'Blood donation, compatibility, wellness, nutrition, first aid, science, coding, or general questions.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.grey, fontSize: 13),
                          ),
                          const SizedBox(height: 16),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            alignment: WrapAlignment.center,
                            children: [
                              ActionChip(
                                label: const Text('Blood compatibility'),
                                onPressed: () => send('Who can donate to AB+ and receive O-?'),
                              ),
                              ActionChip(
                                label: const Text('Iron & nutrition'),
                                onPressed: () => send('What foods support healthy hemoglobin?'),
                              ),
                              ActionChip(
                                label: const Text('Science Q&A'),
                                onPressed: () => send('Explain how oxygen travels in blood.'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  )
                : ListView.builder(
                    controller: scrollController,
                    padding: const EdgeInsets.all(14),
                    itemCount: messages.length + (isSending ? 1 : 0),
                    itemBuilder: (context, index) {
                      if (isSending && index == messages.length) {
                        return Align(
                          alignment: Alignment.centerLeft,
                          child: Container(
                            margin: const EdgeInsets.symmetric(vertical: 4),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFF1E293B),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF00D2FF)),
                                ),
                                SizedBox(width: 10),
                                Text('Thinking...', style: TextStyle(fontSize: 13, color: Colors.grey)),
                              ],
                            ),
                          ),
                        );
                      }

                      final msg = messages[index];
                      final isUser = (msg['role'] ?? msg['sender']) == 'user';
                      final content = (msg['content'] ?? msg['text'] ?? '').toString();
                      return Align(
                        alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.82),
                          margin: const EdgeInsets.symmetric(vertical: 5),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: isUser ? const Color(0xFF00D2FF).withOpacity(0.15) : const Color(0xFF1E293B),
                            border: Border.all(
                              color: isUser ? const Color(0xFF00D2FF) : Colors.grey.withOpacity(0.25),
                            ),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              SelectableText(content, style: const TextStyle(fontSize: 14.5, height: 1.45)),
                              if (!isUser)
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: TextButton.icon(
                                    style: TextButton.styleFrom(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      minimumSize: Size.zero,
                                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                    ),
                                    onPressed: () {
                                      Clipboard.setData(ClipboardData(text: content));
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        const SnackBar(content: Text('Response copied to clipboard.')),
                                      );
                                    },
                                    icon: const Icon(Icons.copy, size: 14, color: Colors.grey),
                                    label: const Text('Copy', style: TextStyle(fontSize: 11, color: Colors.grey)),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
          if (errorMessage != null)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(12, 0, 12, 6),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFF3E3E).withOpacity(0.15),
                border: Border.all(color: const Color(0xFFFF3E3E).withOpacity(0.5)),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(errorMessage!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
            ),
          Container(
            padding: const EdgeInsets.all(10),
            color: const Color(0xFF121620),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: chatController,
                    enabled: !isSending,
                    maxLines: 3,
                    minLines: 1,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => send(),
                    decoration: const InputDecoration(
                      hintText: 'Ask health, blood, science, or general Q&A...',
                      border: OutlineInputBorder(),
                      contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton(
                  onPressed: isSending ? null : () => send(),
                  icon: const Icon(Icons.send, color: Color(0xFFFF3E3E)),
                ),
              ],
            ),
          )
        ],
      ),
    );
  }
}

// 4. Analyzer Tab: AI-Powered Medical Report Scanner
Widget buildMedicalReportAnalysisView(BuildContext context, Map<String, dynamic> analysis) {
  final reportSummary = (analysis['reportSummary'] ?? analysis['status'] ?? 'Some values need attention').toString();
  final overallSummaryText = (analysis['overallSummaryText'] ?? '').toString().trim();
  final urgentCareRequired = analysis['urgentCareRequired'] == true ||
      reportSummary.toLowerCase().contains('urgent');
  final emergencyWarnings = (analysis['emergencyWarningSigns'] is List)
      ? (analysis['emergencyWarningSigns'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
      : <String>[];
  final parameters = (analysis['parameters'] is List)
      ? (analysis['parameters'] as List)
          .whereType<Map>()
          .map((m) => Map<String, dynamic>.from(m))
          .toList()
      : <Map<String, dynamic>>[];
  final precautions = (analysis['precautionsAndLifestyle'] is List)
      ? (analysis['precautionsAndLifestyle'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
      : <String>[];
  final missingInfo = (analysis['missingInformation'] is List)
      ? (analysis['missingInformation'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
      : <String>[];
  final questionsForDoctor = (analysis['questionsForDoctor'] is List)
      ? (analysis['questionsForDoctor'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
      : <String>[];
  final legacyObservations = (analysis['observations'] is List)
      ? (analysis['observations'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
      : <String>[];
  final whenToConsultDoctor = (analysis['whenToConsultDoctor'] ?? '').toString().trim();
  final nextStepsAndFollowUp = (analysis['nextStepsAndFollowUp'] ?? '').toString().trim();
  final educationalDisclaimer = (analysis['educationalDisclaimer'] ??
          'Educational assistance only — not a medical diagnosis or prescription. Please consult a qualified doctor.')
      .toString()
      .trim();

  Color summaryColor = const Color(0xFF10B981);
  if (urgentCareRequired || reportSummary == 'Urgent medical review recommended') {
    summaryColor = const Color(0xFFEF4444);
  } else if (reportSummary == 'Several abnormal values') {
    summaryColor = const Color(0xFFF97316);
  } else if (reportSummary == 'Some values need attention') {
    summaryColor = const Color(0xFFF59E0B);
  }

  Color statusColorFor(String status) {
    final s = status.toLowerCase();
    if (s.contains('critical') || s.contains('urgent')) return const Color(0xFFEF4444);
    if (s == 'high') return const Color(0xFFF97316);
    if (s == 'low') return const Color(0xFFF59E0B);
    return const Color(0xFF10B981);
  }

  Color concernColorFor(String concern) {
    final c = concern.toLowerCase();
    if (c.contains('high')) return const Color(0xFFEF4444);
    if (c.contains('moderate')) return const Color(0xFFF59E0B);
    return const Color(0xFF00D2FF);
  }

  Widget sectionListCard({
    required IconData icon,
    required Color accentColor,
    required String title,
    required List<String> items,
  }) {
    if (items.isEmpty) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF121620),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: accentColor.withOpacity(0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: accentColor),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(color: accentColor, fontWeight: FontWeight.bold, fontSize: 14),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          for (final item in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('• ', style: TextStyle(color: accentColor, fontWeight: FontWeight.bold)),
                  Expanded(
                    child: Text(item, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13, height: 1.4)),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (urgentCareRequired || emergencyWarnings.isNotEmpty)
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFDC2626).withOpacity(0.18),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFEF4444), width: 1.5),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.emergency, color: Color(0xFFFCA5A5), size: 20),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Urgent Medical Attention Recommended',
                      style: TextStyle(color: Color(0xFFFCA5A5), fontWeight: FontWeight.bold, fontSize: 14),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              if (emergencyWarnings.isEmpty)
                const Text(
                  'One or more results may require urgent clinical review. Seek immediate medical care (call 108/112/911 or visit the nearest emergency department) if you have concerning symptoms.',
                  style: TextStyle(color: Colors.white, fontSize: 13, height: 1.4),
                )
              else
                for (final warn in emergencyWarnings)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text('• $warn', style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.4)),
                  ),
            ],
          ),
        ),

      Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: const Color(0xFF121620),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: summaryColor.withOpacity(0.5)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      const Text(
                        'Overall Report Summary',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: summaryColor.withOpacity(0.18),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: summaryColor),
                        ),
                        child: Text(
                          reportSummary,
                          style: TextStyle(color: summaryColor, fontWeight: FontWeight.bold, fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Copy Report Explanation',
                  icon: const Icon(Icons.copy, size: 18, color: Color(0xFF94A3B8)),
                  onPressed: () {
                    final buf = StringBuffer()
                      ..writeln('LifeLink AI Medical Report Explanation (Educational Only)')
                      ..writeln('Overall Summary: $reportSummary')
                      ..writeln(overallSummaryText);
                    for (final p in parameters) {
                      buf.writeln(
                        '- ${p['name']}: ${p['value']} ${p['unit'] ?? ''} | Ref: ${p['referenceRange']} | ${p['status']} (${p['concernLevel']})',
                      );
                    }
                    buf.writeln('\n$educationalDisclaimer');
                    Clipboard.setData(ClipboardData(text: buf.toString()));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Medical report explanation copied.')),
                    );
                  },
                ),
              ],
            ),
            if (overallSummaryText.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(overallSummaryText, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13.5, height: 1.45)),
            ],
            if ((analysis['donationEligibility'] ?? '').toString().trim().isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'Blood Donation Pre-Screening: ${analysis['donationEligibility']}',
                style: const TextStyle(color: Color(0xFF00D2FF), fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ],
          ],
        ),
      ),

      sectionListCard(
        icon: Icons.help_outline,
        accentColor: const Color(0xFFF59E0B),
        title: 'Missing Essential Information (For Better Accuracy)',
        items: missingInfo,
      ),

      const SizedBox(height: 14),
      Text(
        'Extracted Lab Parameters (${parameters.length})',
        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15),
      ),
      const SizedBox(height: 8),

      if (parameters.isEmpty)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF121620),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: Colors.white12),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'No clear lab parameters could be extracted without guessing.',
                style: TextStyle(color: Colors.orangeAccent, fontWeight: FontWeight.w600, fontSize: 13),
              ),
              for (final obs in legacyObservations)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text('• $obs', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 13)),
                ),
            ],
          ),
        )
      else
        for (final p in parameters) ...[
          Builder(builder: (_) {
            final status = (p['status'] ?? 'Normal').toString();
            final concern = (p['concernLevel'] ?? 'Low concern').toString();
            final sc = statusColorFor(status);
            final cc = concernColorFor(concern);
            final valStr = [p['value'], p['unit']].where((v) => v != null && v.toString().trim().isNotEmpty).join(' ');
            final reasons = (p['possibleReasons'] is List)
                ? (p['possibleReasons'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
                : <String>[];
            final explanation = (p['simpleExplanation'] ?? '').toString().trim();

            return Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFF121620),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: sc.withOpacity(0.45)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          (p['name'] ?? 'Parameter').toString(),
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14.5),
                        ),
                      ),
                      Text(
                        valStr.isNotEmpty ? valStr : 'Not reported',
                        style: TextStyle(color: sc, fontWeight: FontWeight.bold, fontSize: 15),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: sc.withOpacity(0.16),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: sc.withOpacity(0.7)),
                        ),
                        child: Text(status, style: TextStyle(color: sc, fontWeight: FontWeight.bold, fontSize: 11)),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: cc.withOpacity(0.14),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: cc.withOpacity(0.6)),
                        ),
                        child: Text(concern, style: TextStyle(color: cc, fontWeight: FontWeight.w600, fontSize: 11)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Reference Range: ${p['referenceRange'] ?? 'Not provided'} (${p['referenceRangeSource'] ?? 'Printed on report'})',
                    style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  ),
                  if (explanation.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      explanation,
                      style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13, height: 1.4),
                    ),
                  ],
                  if (reasons.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    const Text(
                      'Possible educational reasons (not a diagnosis):',
                      style: TextStyle(color: Color(0xFFFCA5A5), fontWeight: FontWeight.w600, fontSize: 12),
                    ),
                    const SizedBox(height: 3),
                    for (final r in reasons)
                      Text('• $r', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12.5, height: 1.35)),
                  ],
                ],
              ),
            );
          }),
        ],

      sectionListCard(
        icon: Icons.restaurant_menu,
        accentColor: const Color(0xFF10B981),
        title: 'Precautions, Diet & Lifestyle Suggestions',
        items: precautions,
      ),

      if (whenToConsultDoctor.isNotEmpty || nextStepsAndFollowUp.isNotEmpty)
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(top: 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF121620),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFF00D2FF).withOpacity(0.35)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.medical_information_outlined, size: 18, color: Color(0xFF00D2FF)),
                  SizedBox(width: 8),
                  Text(
                    'Doctor Consultation & Follow-Up Next Steps',
                    style: TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.bold, fontSize: 14),
                  ),
                ],
              ),
              if (whenToConsultDoctor.isNotEmpty) ...[
                const SizedBox(height: 8),
                const Text('When to consult a doctor:', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w600, fontSize: 12)),
                const SizedBox(height: 2),
                Text(whenToConsultDoctor, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13, height: 1.4)),
              ],
              if (nextStepsAndFollowUp.isNotEmpty) ...[
                const SizedBox(height: 8),
                const Text('Recommended next steps & follow-up testing:', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w600, fontSize: 12)),
                const SizedBox(height: 2),
                Text(nextStepsAndFollowUp, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13, height: 1.4)),
              ],
            ],
          ),
        ),

      sectionListCard(
        icon: Icons.chat_bubble_outline,
        accentColor: const Color(0xFF8B5CF6),
        title: 'Helpful Questions to Ask Your Doctor',
        items: questionsForDoctor,
      ),

      Container(
        width: double.infinity,
        margin: const EdgeInsets.only(top: 14),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: const Color(0xFF1E293B).withOpacity(0.6),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: Colors.white12),
        ),
        child: Text(
          '⚕️ $educationalDisclaimer',
          style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5, height: 1.4),
        ),
      ),
    ],
  );
}

class AnalyzerTab extends StatefulWidget {
  const AnalyzerTab({super.key});

  @override
  State<AnalyzerTab> createState() => _AnalyzerTabState();
}

class _AnalyzerTabState extends State<AnalyzerTab> {
  final textController = TextEditingController();
  final ageController = TextEditingController();
  final notesController = TextEditingController();
  String selectedSex = 'Not specified';
  String selectedFasting = 'Not specified';
  String? uploadedFileName;
  String? uploadedFileSize;
  String? uploadedMimeType;
  String? uploadedBase64;
  bool isAnalyzing = false;
  String? errorMessage;
  Map<String, dynamic>? results;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final auth = Provider.of<AuthProvider>(context, listen: false);
      final user = auth.user;
      if (user != null) {
        final rawAge = user['age'];
        if (rawAge != null && ageController.text.isEmpty && rawAge.toString().trim().isNotEmpty) {
          ageController.text = rawAge.toString().trim();
        }
        final rawSex = (user['gender'] ?? '').toString().trim();
        if (rawSex == 'Male' || rawSex == 'Female' || rawSex == 'Other') {
          setState(() => selectedSex = rawSex);
        }
      }
    });
  }

  @override
  void dispose() {
    textController.dispose();
    ageController.dispose();
    notesController.dispose();
    super.dispose();
  }

  Future<void> _pickReport() async {
    final picked = await pickLocalReportFile();
    if (!mounted || picked == null) return;
    if (picked['error'] != null) {
      setState(() => errorMessage = picked['error'].toString());
      return;
    }
    setState(() {
      errorMessage = null;
      uploadedFileName = (picked['name'] ?? 'Medical_Report').toString();
      uploadedFileSize = (picked['sizeLabel'] ?? '').toString();
      uploadedMimeType = (picked['mimeType'] ?? '').toString();
      uploadedBase64 = (picked['fileBase64'] ?? '').toString();
      final txt = (picked['text'] ?? '').toString().trim();
      if (txt.isNotEmpty) {
        textController.text = txt;
      }
    });
  }

  void _clearAttachment() {
    setState(() {
      uploadedFileName = null;
      uploadedFileSize = null;
      uploadedMimeType = null;
      uploadedBase64 = null;
    });
  }

  Future<void> analyze() async {
    final manualText = textController.text.trim();
    final hasFile = uploadedBase64 != null && uploadedBase64!.isNotEmpty;
    if (manualText.isEmpty && !hasFile) {
      setState(() {
        errorMessage = 'Please upload a PDF/JPG/JPEG/PNG medical report or paste/type report values first.';
      });
      return;
    }

    final auth = Provider.of<AuthProvider>(context, listen: false);
    setState(() {
      isAnalyzing = true;
      errorMessage = null;
    });

    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/ai/analyze-report'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode({
          'reportText': manualText,
          if (hasFile) 'fileBase64': uploadedBase64,
          if (hasFile && uploadedMimeType != null) 'mimeType': uploadedMimeType,
          if (hasFile && uploadedFileName != null) 'fileName': uploadedFileName,
          if (ageController.text.trim().isNotEmpty) 'age': ageController.text.trim(),
          if (selectedSex != 'Not specified') 'sex': selectedSex,
          if (selectedFasting != 'Not specified') 'fastingStatus': selectedFasting,
          if (notesController.text.trim().isNotEmpty) 'notes': notesController.text.trim(),
        }),
      ).timeout(const Duration(seconds: 75));

      Map<String, dynamic> data = {};
      if (res.body.isNotEmpty) {
        try {
          final decoded = jsonDecode(res.body);
          if (decoded is Map) data = Map<String, dynamic>.from(decoded);
        } catch (_) {}
      }

      if (!mounted) return;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true && data['analysis'] is Map) {
        setState(() => results = Map<String, dynamic>.from(data['analysis'] as Map));
      } else {
        setState(() {
          errorMessage = (data['message'] ?? 'Unable to scan medical report (${res.statusCode}).').toString();
        });
      }
    } on TimeoutException {
      if (!mounted) return;
      setState(() {
        errorMessage = 'Report scanning timed out. Try a clearer, smaller file or paste the key report values below.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        errorMessage = 'Unable to connect to the Medical Report Scanner (${auth.apiBaseUrl}). Please check connection and retry.';
      });
    } finally {
      if (mounted) setState(() => isAnalyzing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasAttachment = uploadedFileName != null;
    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        backgroundColor: const Color(0xFF121620),
        title: const Text('📄 AI Medical Report Scanner'),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF00D2FF).withOpacity(0.08),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFF00D2FF).withOpacity(0.3)),
              ),
              child: const Text(
                '🔒 Private & Educational: Uploaded PDF, JPG, JPEG, and PNG reports are analyzed securely in memory and never stored permanently. This tool explains lab values in plain English and never diagnoses or prescribes.',
                style: TextStyle(color: Color(0xFFBAE6FD), fontSize: 12, height: 1.4),
              ),
            ),
            const SizedBox(height: 14),

            const Text(
              '1. Upload Medical Report (PDF, JPG, JPEG, PNG)',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Colors.white),
            ),
            const SizedBox(height: 8),
            InkWell(
              onTap: isAnalyzing ? null : _pickReport,
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFF121620),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: hasAttachment ? const Color(0xFF10B981) : const Color(0xFF8B5CF6).withOpacity(0.5),
                  ),
                ),
                child: !hasAttachment
                    ? const Column(
                        children: [
                          Icon(Icons.document_scanner_outlined, color: Color(0xFF8B5CF6), size: 36),
                          SizedBox(height: 8),
                          Text(
                            'Upload Medical Report (PDF, JPG, JPEG, PNG)',
                            style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                          ),
                          SizedBox(height: 4),
                          Text(
                            'Extracts parameters, values, units, and printed reference ranges (Max 10 MB)',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                          ),
                        ],
                      )
                    : Row(
                        children: [
                          Icon(
                            (uploadedMimeType ?? '').contains('pdf') ? Icons.picture_as_pdf : Icons.image_outlined,
                            color: const Color(0xFF10B981),
                            size: 30,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  uploadedFileName!,
                                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                                  overflow: TextOverflow.ellipsis,
                                ),
                                Text(
                                  '${uploadedFileSize ?? ''} • Ready for AI extraction',
                                  style: const TextStyle(color: Color(0xFF10B981), fontSize: 11.5),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: 'Remove attached report',
                            icon: const Icon(Icons.close, color: Colors.grey),
                            onPressed: isAnalyzing ? null : _clearAttachment,
                          ),
                        ],
                      ),
              ),
            ),

            const SizedBox(height: 16),
            const Text(
              '2. Manual Report Entry (Preserved & Optional with Upload)',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Colors.white),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: textController,
              maxLines: 6,
              decoration: const InputDecoration(
                hintText: 'Paste or type lab values e.g. Hemoglobin: 11.2 g/dL (Ref: 12.0-15.5), Fasting Glucose: 126 mg/dL, WBC: 12,400 /mcL...',
                border: OutlineInputBorder(),
              ),
            ),

            const SizedBox(height: 14),
            const Text(
              '3. Patient Context (Optional — helps choose accurate ranges)',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Colors.white),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: ageController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Age (yrs)',
                      border: OutlineInputBorder(),
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    isExpanded: true,
                    value: selectedSex,
                    decoration: const InputDecoration(
                      labelText: 'Sex',
                      border: OutlineInputBorder(),
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                    items: const ['Not specified', 'Female', 'Male', 'Other']
                        .map((s) => DropdownMenuItem(value: s, child: Text(s, overflow: TextOverflow.ellipsis)))
                        .toList(),
                    onChanged: (val) => setState(() => selectedSex = val ?? 'Not specified'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              isExpanded: true,
              value: selectedFasting,
              decoration: const InputDecoration(
                labelText: 'Fasting Status',
                border: OutlineInputBorder(),
                contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
              ),
              items: const ['Not specified', 'Fasting', 'Non-fasting']
                  .map((s) => DropdownMenuItem(value: s, child: Text(s, overflow: TextOverflow.ellipsis)))
                  .toList(),
              onChanged: (val) => setState(() => selectedFasting = val ?? 'Not specified'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: notesController,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Symptoms / Reason for Test (Optional)',
                hintText: 'e.g. fatigue, routine health checkup, post-meal test',
                border: OutlineInputBorder(),
                contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              ),
            ),

            if (errorMessage != null) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFF3E3E).withOpacity(0.15),
                  border: Border.all(color: const Color(0xFFFF3E3E).withOpacity(0.5)),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(errorMessage!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12.5)),
              ),
            ],

            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF8B5CF6),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: isAnalyzing ? null : analyze,
                icon: isAnalyzing
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.analytics_outlined),
                label: Text(
                  isAnalyzing ? 'Scanning & Explaining Report with AI...' : 'Scan & Explain Medical Report',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5),
                ),
              ),
            ),
            const SizedBox(height: 20),
            if (results != null) buildMedicalReportAnalysisView(context, results!),
          ],
        ),
      ),
    );
  }
}

// 5. Real-Time Savior Points, Levels, Wallet, Transactions & Appreciation Certificates Tab
class RewardsTab extends StatefulWidget {
  const RewardsTab({super.key});

  @override
  State<RewardsTab> createState() => _RewardsTabState();
}

class _RewardsTabState extends State<RewardsTab> {
  bool isLoading = true;
  int points = 0;
  int completedCount = 0;
  int livesHelped = 0;
  String rewardLevel = 'Bronze Savior';
  Map<String, dynamic> levelProgress = {};
  Map<String, dynamic>? eligibility;
  String referralCode = '';
  List<dynamic> badges = [];
  List<dynamic> achievements = [];
  List<dynamic> transactions = [];
  List<dynamic> certificates = [];
  List<dynamic> claimedRewards = [];
  List<dynamic> catalog = [];
  Map<String, dynamic> pointValues = {
    'VERIFIED_DONATION': 100,
    'EMERGENCY_REQUEST_HELP': 50,
    'VERIFIED_APPOINTMENT': 20,
    'REFERRAL_SIGNUP': 10,
    'COMPLETE_PROFILE': 5,
  };
  IO.Socket? _socketRef;
  late final void Function(dynamic) _onRewardsEvent;

  @override
  void initState() {
    super.initState();
    _onRewardsEvent = (_) {
      if (mounted) _loadRewardsSummary();
    };
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadRewardsSummary();
      final auth = Provider.of<AuthProvider>(context, listen: false);
      _socketRef = auth.socket;
      _socketRef?.on('rewards_updated', _onRewardsEvent);
      _socketRef?.on('donation_confirmed', _onRewardsEvent);
    });
  }

  @override
  void dispose() {
    _socketRef?.off('rewards_updated', _onRewardsEvent);
    _socketRef?.off('donation_confirmed', _onRewardsEvent);
    super.dispose();
  }

  Future<void> _loadRewardsSummary() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.token.isEmpty) {
      if (mounted) setState(() => isLoading = false);
      return;
    }
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/rewards/my'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 12));
      if (!mounted) return;
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        if (data['success'] == true) {
          setState(() {
            points = (data['points'] as num?)?.toInt() ?? 0;
            completedCount = (data['completedCount'] as num?)?.toInt() ?? 0;
            livesHelped = (data['livesHelped'] as num?)?.toInt() ?? completedCount;
            rewardLevel = (data['rewardLevel'] ?? 'Bronze Savior').toString();
            levelProgress = data['levelProgress'] is Map ? Map<String, dynamic>.from(data['levelProgress']) : {};
            eligibility = data['eligibility'] is Map ? Map<String, dynamic>.from(data['eligibility']) : null;
            referralCode = (data['referralCode'] ?? '').toString();
            badges = data['badges'] is List ? data['badges'] as List<dynamic> : [];
            achievements = data['achievements'] is List ? data['achievements'] as List<dynamic> : [];
            transactions = data['transactions'] is List ? data['transactions'] as List<dynamic> : [];
            certificates = data['certificates'] is List ? data['certificates'] as List<dynamic> : [];
            claimedRewards = data['claimedRewards'] is List ? data['claimedRewards'] as List<dynamic> : [];
            catalog = data['rewardCatalog'] is List ? data['rewardCatalog'] as List<dynamic> : [];
            if (data['rewardConfig'] is Map && data['rewardConfig']['pointValues'] is Map) {
              pointValues = Map<String, dynamic>.from(data['rewardConfig']['pointValues']);
            }
            isLoading = false;
          });
          return;
        }
      }
    } catch (_) {}
    if (mounted) setState(() => isLoading = false);
  }

  Future<void> _redeemVoucher(String rewardId, String title, int cost) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/rewards/claim'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({'rewardId': rewardId, 'rewardTitle': title, 'pointsCost': cost}),
      ).timeout(const Duration(seconds: 12));
      if (!mounted) return;
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['success'] == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFF10B981),
            content: Text('Claimed! Voucher Code: ${data['claimCode']}'),
          ),
        );
        _loadRewardsSummary();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFDC2626),
            content: Text((data['message'] ?? 'Unable to claim reward').toString()),
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Network error while redeeming reward.')),
      );
    }
  }

  void _showCertificateDialog(Map<String, dynamic> cert) {
    final certId = (cert['certificateId'] ?? '').toString();
    final donorName = (cert['donorName'] ?? 'LifeLink AI Savior').toString();
    final hospital = (cert['hospitalName'] ?? 'Authorized Blood Centre').toString();
    final dateStr = formatDdMmYyyy(cert['donationDate']);
    final blood = (cert['bloodGroup'] ?? 'O+').toString();
    final dType = (cert['donationType'] ?? 'Whole Blood').toString();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF121620),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: Color(0xFFFBBF24), width: 1.5),
        ),
        title: const Row(
          children: [
            OfficialLifeLinkLogo(size: 36, padding: 3, borderRadius: 8),
            SizedBox(width: 10),
            Expanded(
              child: Text(
                'Donation Appreciation Certificate',
                style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('LIFELINK AI VERIFIED CREDENTIAL', style: TextStyle(color: Color(0xFF00D2FF), fontSize: 11, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            _certRow('Donor Name', donorName),
            _certRow('Certificate ID', certId, valueColor: const Color(0xFF00D2FF)),
            _certRow('Donation Date', dateStr, valueColor: const Color(0xFF10B981)),
            _certRow('Blood Group & Type', '$blood • $dType', valueColor: const Color(0xFFFF3E3E)),
            _certRow('Center / Hospital', hospital),
          ],
        ),
        actions: [
          TextButton.icon(
            onPressed: () {
              final textCopy = 'LifeLink AI Appreciation Certificate\nCertificate ID: $certId\nDonor: $donorName\nBlood Group: $blood ($dType)\nCenter: $hospital\nDonation Date: $dateStr';
              Clipboard.setData(ClipboardData(text: textCopy));
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('Certificate $certId details copied to save/share!')),
              );
            },
            icon: const Icon(Icons.download_rounded, color: Color(0xFF10B981)),
            label: const Text('Download / Save', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold)),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Close', style: TextStyle(color: Colors.white70)),
          ),
        ],
      ),
    );
  }

  Widget _certRow(String label, String val, {Color valueColor = Colors.white}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: Colors.grey, fontSize: 12)),
          const SizedBox(width: 10),
          Flexible(
            child: Text(val, textAlign: TextAlign.right, style: TextStyle(color: valueColor, fontWeight: FontWeight.bold, fontSize: 12.5)),
          ),
        ],
      ),
    );
  }

  Color _tierAccentColor(String level) {
    if (level == 'Gold Savior') return const Color(0xFFFBBF24);
    if (level == 'Silver Savior') return const Color(0xFFE2E8F0);
    return const Color(0xFFF97316);
  }

  String _tierEmoji(String level) {
    if (level == 'Gold Savior') return '🥇';
    if (level == 'Silver Savior') return '🥈';
    return '🥉';
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    final user = auth.user;

    final qrData = jsonEncode({
      'id': user?['id'] ?? user?['_id'] ?? '',
      'name': user?['name'] ?? 'Member',
      'blood': user?['bloodGroup'] ?? 'O+',
    });

    final currentPoints = points;
    final tierColor = _tierAccentColor(rewardLevel);
    final tierIcon = _tierEmoji(rewardLevel);
    final double targetProgress = ((levelProgress['progressPct'] as num?)?.toDouble() ??
            (currentPoints >= 500
                ? 100.0
                : (currentPoints >= 200 ? ((currentPoints - 200) / 3.0) : (currentPoints / 2.0))))
        .clamp(0.0, 100.0) /
        100.0;
    final nextLevel = levelProgress['nextLevel']?.toString();
    final ptsToNext = (levelProgress['pointsToNextLevel'] as num?)?.toInt() ?? 0;

    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        backgroundColor: const Color(0xFF121620),
        title: const Row(
          children: [
            OfficialLifeLinkLogo(size: 28, padding: 2, borderRadius: 6),
            SizedBox(width: 10),
            Text('Savior Wallet & Rewards', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh Savior Wallet',
            icon: const Icon(Icons.refresh),
            onPressed: _loadRewardsSummary,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadRewardsSummary,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (isLoading)
                const Padding(
                  padding: EdgeInsets.only(bottom: 12),
                  child: LinearProgressIndicator(color: Color(0xFFFF3E3E)),
                ),

              // Eligibility safety reminder when medically ineligible
              if (eligibility != null && eligibility!['isEligible'] == false)
                Container(
                  margin: const EdgeInsets.only(bottom: 14),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF59E0B).withOpacity(0.14),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFF59E0B).withOpacity(0.45)),
                  ),
                  child: Text(
                    '⚕️ Medical & Cooldown Notice: ${eligibility!['statusLabel'] ?? 'Currently ineligible to donate'}. Please rest until cleared; non-clinical milestones remain active.',
                    style: const TextStyle(color: Color(0xFFFDE68A), fontSize: 12.5),
                  ),
                ),

              // Flipping Wallet Card
              FlippingWalletCard(
                user: user ?? {},
                points: currentPoints,
                completedCount: completedCount,
                livesHelped: livesHelped,
                rewardLevel: rewardLevel,
                tierColor: tierColor,
                tierEmoji: tierIcon,
                badges: badges,
                qrData: qrData,
              ),
              const SizedBox(height: 18),

              // Animated Level Progress Card
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFF121620),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: tierColor.withOpacity(0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          nextLevel != null ? 'Progress to $nextLevel' : 'Gold Savior Max Tier',
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                        Text(
                          nextLevel != null ? '$ptsToNext pts left' : '100%',
                          style: TextStyle(color: tierColor, fontWeight: FontWeight.bold, fontSize: 13),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TweenAnimationBuilder<double>(
                      tween: Tween<double>(begin: 0.0, end: targetProgress),
                      duration: const Duration(milliseconds: 800),
                      curve: Curves.easeOutCubic,
                      builder: (context, val, _) => ClipRRect(
                        borderRadius: BorderRadius.circular(999),
                        child: LinearProgressIndicator(
                          value: val,
                          minHeight: 11,
                          backgroundColor: Colors.white10,
                          valueColor: AlwaysStoppedAnimation<Color>(tierColor),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    const Wrap(
                      spacing: 10,
                      runSpacing: 4,
                      children: [
                        Text('🥉 Bronze: 0–199', style: TextStyle(color: Colors.grey, fontSize: 11)),
                        Text('🥈 Silver: 200–499', style: TextStyle(color: Colors.grey, fontSize: 11)),
                        Text('🥇 Gold: 500+', style: TextStyle(color: Colors.grey, fontSize: 11)),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Referral Code Card
              if (referralCode.isNotEmpty)
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: const Color(0xFF121620),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: const Color(0xFF00D2FF).withOpacity(0.35)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.share, color: Color(0xFF00D2FF)),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Refer a Donor (+${pointValues['REFERRAL_SIGNUP'] ?? 10} pts)',
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13.5),
                            ),
                            Text(
                              'Your Referral Code: $referralCode',
                              style: const TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.w600, fontSize: 12.5),
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: referralCode));
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Referral code $referralCode copied!')),
                          );
                        },
                        child: const Text('Copy', style: TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.bold)),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 18),

              // Redeem Savior Vouchers
              const Text('Redeem Savior Vouchers:', style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold, color: Colors.white)),
              const SizedBox(height: 8),
              ...(catalog.isNotEmpty
                      ? catalog
                      : [
                          {'id': 'wellness_checkup', 'title': 'Free Health Checkup', 'description': 'Comprehensive clinical diagnostic voucher', 'pointsCost': 200, 'icon': '🩺'},
                          {'id': 'coffee_snack', 'title': 'Free Coffee Reward', 'description': 'Complimentary coffee & recovery snack', 'pointsCost': 80, 'icon': '☕'},
                        ])
                  .map((item) {
                final cost = (item['pointsCost'] as num?)?.toInt() ?? 100;
                final title = (item['title'] ?? 'Reward').toString();
                final rid = (item['id'] ?? title).toString();
                return Card(
                  color: const Color(0xFF121620),
                  child: ListTile(
                    title: Text('${item['icon'] ?? '🎁'} $title', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                    subtitle: Text('Cost: $cost Savior Points', style: const TextStyle(color: Colors.grey)),
                    trailing: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E)),
                      onPressed: currentPoints >= cost ? () => _redeemVoucher(rid, title, cost) : null,
                      child: const Text('Claim'),
                    ),
                  ),
                );
              }),
              const SizedBox(height: 18),

              // Digital Achievement Badges
              const Text('Digital Achievement Badges:', style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold, color: Colors.white)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _badgeChip('🥉 Bronze Savior', true),
                  _badgeChip('🥈 Silver Savior', currentPoints >= 200 || badges.contains('Silver Savior')),
                  _badgeChip('🥇 Gold Savior', currentPoints >= 500 || badges.contains('Gold Savior')),
                  ...achievements.map((a) => _badgeChip('${a['icon'] ?? '🏅'} ${a['title']}', a['unlocked'] == true)),
                ],
              ),
              const SizedBox(height: 18),

              // Digital Certificates
              Text('Digital Certificates (${certificates.length}):', style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold, color: Colors.white)),
              const SizedBox(height: 8),
              if (certificates.isEmpty)
                const Text('Certificates are issued automatically after each verified donation.', style: TextStyle(color: Colors.grey, fontSize: 13))
              else
                ...certificates.map((cert) {
                  final map = Map<String, dynamic>.from(cert as Map);
                  return Card(
                    color: const Color(0xFF121620),
                    child: ListTile(
                      leading: const Icon(Icons.verified, color: Color(0xFF00D2FF)),
                      title: Text('${map['certificateId']}', style: const TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.bold, fontSize: 13.5)),
                      subtitle: Text(
                        '${map['hospitalName'] ?? 'Blood Centre'} • ${formatDdMmYyyy(map['donationDate'])}',
                        style: const TextStyle(color: Colors.white70, fontSize: 12),
                      ),
                      trailing: TextButton(
                        onPressed: () => _showCertificateDialog(map),
                        child: const Text('View / Save'),
                      ),
                    ),
                  );
                }),
              const SizedBox(height: 18),

              // Recent Points Transaction History
              Text('Recent Points History (${transactions.length}):', style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold, color: Colors.white)),
              const SizedBox(height: 8),
              if (transactions.isEmpty)
                const Text('No verified point transactions recorded yet.', style: TextStyle(color: Colors.grey, fontSize: 13))
              else
                ...transactions.map((tx) {
                  final pts = (tx['points'] as num?)?.toInt() ?? 0;
                  return Card(
                    color: const Color(0xFF121620),
                    child: ListTile(
                      title: Text((tx['title'] ?? '').toString(), style: const TextStyle(color: Colors.white, fontSize: 13.5)),
                      subtitle: Text(formatDdMmYyyy(tx['createdAt']), style: const TextStyle(color: Colors.grey, fontSize: 11.5)),
                      trailing: Text(
                        pts >= 0 ? '+$pts pts' : '$pts pts',
                        style: TextStyle(
                          color: pts >= 0 ? const Color(0xFF10B981) : const Color(0xFFF87171),
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  );
                }),
            ],
          ),
        ),
      ),
    );
  }

  Widget _badgeChip(String label, bool unlocked) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: unlocked ? const Color(0xFF10B981).withOpacity(0.16) : const Color(0xFF121620),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: unlocked ? const Color(0xFF10B981).withOpacity(0.55) : Colors.white12),
      ),
      child: Text(
        label,
        style: TextStyle(color: unlocked ? Colors.white : Colors.grey, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

// Custom Stateful widget that supports Y-axis flipping animations inside Flutter
class FlippingWalletCard extends StatefulWidget {
  final Map<String, dynamic> user;
  final int points;
  final int completedCount;
  final int livesHelped;
  final String rewardLevel;
  final Color tierColor;
  final String tierEmoji;
  final List<dynamic> badges;
  final String qrData;

  const FlippingWalletCard({
    super.key,
    required this.user,
    required this.points,
    required this.completedCount,
    this.livesHelped = 0,
    this.rewardLevel = 'Bronze Savior',
    this.tierColor = const Color(0xFFF97316),
    this.tierEmoji = '🥉',
    required this.badges,
    required this.qrData,
  });

  @override
  State<FlippingWalletCard> createState() => _FlippingWalletCardState();
}

class _FlippingWalletCardState extends State<FlippingWalletCard> with SingleTickerProviderStateMixin {
  late AnimationController _controller;
  bool isFront = true;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 600),
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void toggleCard() {
    if (isFront) {
      _controller.forward();
    } else {
      _controller.reverse();
    }
    setState(() => isFront = !isFront);
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: GestureDetector(
        onTap: toggleCard,
        child: AnimatedBuilder(
          animation: _controller,
          builder: (context, child) {
            final double value = _controller.value * 3.14159265;
            final isBackSide = value >= 3.14159265 / 2;

            return Transform(
              alignment: Alignment.center,
              transform: Matrix4.identity()
                ..setEntry(3, 2, 0.001)
                ..rotateY(value),
              child: isBackSide
                  ? Transform(
                      alignment: Alignment.center,
                      transform: Matrix4.identity()..rotateY(3.14159265),
                      child: _buildCardBack(),
                    )
                  : _buildCardFront(),
            );
          },
        ),
      ),
    );
  }

  Widget _buildCardFront() {
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: widget.tierColor.withOpacity(0.45)),
      ),
      color: const Color(0xFF1E293B),
      child: Container(
        width: 320,
        height: 365,
        padding: const EdgeInsets.all(22),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'LIFELINK SAVIOR WALLET',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.grey),
                ),
                Text(
                  widget.user['bloodGroup'] ?? 'O+',
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: Color(0xFFFF3E3E)),
                )
              ],
            ),
            Center(
              child: Column(
                children: [
                  const OfficialLifeLinkLogo(size: 56, padding: 4, borderRadius: 12),
                  const SizedBox(height: 10),
                  Text(
                    widget.user['name'] ?? 'LifeLink Member',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: Colors.white),
                  ),
                  const SizedBox(height: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: widget.tierColor.withOpacity(0.16),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: widget.tierColor.withOpacity(0.5)),
                    ),
                    child: Text(
                      '${widget.tierEmoji} ${widget.rewardLevel}',
                      style: TextStyle(color: widget.tierColor, fontSize: 12.5, fontWeight: FontWeight.bold),
                    ),
                  ),
                ],
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('SAVIOR POINTS', style: TextStyle(fontSize: 9, color: Colors.grey)),
                    Text('${widget.points}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.amber)),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('DONATIONS', style: TextStyle(fontSize: 9, color: Colors.grey)),
                    Text('${widget.completedCount}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Color(0xFF00D2FF))),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('LIVES HELPED', style: TextStyle(fontSize: 9, color: Colors.grey)),
                    Text('${widget.livesHelped}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.greenAccent)),
                  ],
                ),
              ],
            ),
            const Center(
              child: Text(
                'Tap to view Digital QR ID Card',
                style: TextStyle(fontSize: 10, color: Colors.grey),
              ),
            )
          ],
        ),
      ),
    );
  }

  Widget _buildCardBack() {
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      color: const Color(0xFF0F172A),
      child: Container(
        width: 320,
        height: 365,
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Text(
              'Digital Donor QR ID',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
              ),
              child: QrImageView(
                data: widget.qrData,
                version: QrVersions.auto,
                size: 150.0,
                foregroundColor: Colors.black,
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'Scan at the blood collection bank to authorize verification instantly.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 11),
            ),
            const SizedBox(height: 12),
            const Text('Tap card to flip back', style: TextStyle(fontSize: 10, color: Colors.grey)),
          ],
        ),
      ),
    );
  }
}

// 6. Nearby Blood Donors Screen
class NearbyDonorsTab extends StatefulWidget {
  const NearbyDonorsTab({super.key});

  @override
  State<NearbyDonorsTab> createState() => _NearbyDonorsTabState();
}

class _NearbyDonorsTabState extends State<NearbyDonorsTab> {
  String selectedGroup = 'All';
  double maxDistance = 30.0;
  bool availableOnly = true;
  final searchController = TextEditingController();

  List<Map<String, dynamic>> allDonors = [];
  bool isLoading = false;
  String errorMsg = '';

  @override
  void initState() {
    super.initState();
    fetchDonors();
  }

  Future<void> fetchDonors() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.token.isEmpty || !auth.isUser) {
      if (mounted) {
        setState(() {
          allDonors = [];
          isLoading = false;
        });
      }
      return;
    }

    setState(() {
      isLoading = true;
      errorMsg = '';
    });

    try {
      final uri = Uri.parse(
        '${auth.apiBaseUrl}/auth/donors?lat=${auth.userLat}&lon=${auth.userLon}&radiusKm=${maxDistance.toInt()}&bloodGroup=${Uri.encodeComponent(selectedGroup)}&availableOnly=$availableOnly&matchedOnly=true',
      );
      final res = await http.get(
        uri,
        headers: {'Authorization': 'Bearer ${auth.token}'},
      ).timeout(const Duration(seconds: 10));

      if (!mounted) return;
      if (res.statusCode == 401) {
        auth.logout();
        return;
      }

      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true && data['donors'] is List) {
        final List<dynamic> list = data['donors'];
        final String selfId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
        final Set<String> seenIds = <String>{};
        final List<Map<String, dynamic>> verifiedDonors = [];

        for (final item in list) {
          if (item is! Map) continue;
          final d = Map<String, dynamic>.from(item);
          final String id = (d['_id'] ?? d['id'] ?? '').toString();
          final String name = (d['name'] ?? '').toString().trim();
          final String bloodGroup = (d['bloodGroup'] ?? '').toString().trim();
          final String roleUpper = (d['role'] ?? '').toString().trim().toUpperCase();

          if (id.isEmpty || id == selfId || seenIds.contains(id)) continue;
          if (roleUpper != 'DONOR' || name.isEmpty || bloodGroup.isEmpty) continue;
          if (availableOnly && d['isAvailable'] != true) continue;
          if (d['hasValidLocation'] == false) continue;
          seenIds.add(id);

          double? dLat;
          double? dLon;
          final coords = d['location'] is Map ? d['location']['coordinates'] : null;
          if (coords is List && coords.length >= 2) {
            final parsedLon = coords[0] is num ? (coords[0] as num).toDouble() : double.tryParse(coords[0].toString());
            final parsedLat = coords[1] is num ? (coords[1] as num).toDouble() : double.tryParse(coords[1].toString());
            if (parsedLat != null && parsedLon != null && (parsedLat != 0.0 || parsedLon != 0.0)) {
              dLat = parsedLat;
              dLon = parsedLon;
            }
          }

          double? dist;
          if (d['distance'] is num) {
            dist = (d['distance'] as num).toDouble();
          } else if (dLat != null && dLon != null) {
            dist = double.parse(calculateHaversineDistance(auth.userLat, auth.userLon, dLat, dLon).toStringAsFixed(1));
          }

          final dynamic rawScore = d['aiMatchPercentage'] ?? d['score'] ?? d['matchScore'];
          final int? realScore = rawScore is num ? rawScore.round() : null;
          final String rawPhone = (d['phone'] ?? '').toString().trim();

          verifiedDonors.add({
            'id': id,
            'name': name,
            'bloodGroup': bloodGroup,
            'dist': dist,
            'lat': dLat,
            'lon': dLon,
            'score': realScore,
            'phone': rawPhone.isNotEmpty ? rawPhone : null,
            'address': (d['address'] ?? 'Registered Area').toString(),
            'isAvailable': d['isAvailable'] == true,
            'statusText': d['isAvailable'] == true ? 'Available' : 'Unavailable',
            'requestStatus': 'None',
          });
        }

        setState(() {
          allDonors = verifiedDonors;
          errorMsg = '';
        });
      } else {
        setState(() {
          allDonors = [];
          errorMsg = (data['message'] ?? 'Unable to load registered donors.').toString();
        });
      }
    } catch (e) {
      debugPrint('Error fetching donors: $e');
      if (!mounted) return;
      setState(() {
        allDonors = [];
        errorMsg = 'Unable to connect to server to load registered donors.';
      });
    } finally {
      if (mounted) setState(() => isLoading = false);
    }
  }

  Future<void> _contactDonor(String phone) async {
    final Uri uri = Uri.parse('tel:$phone');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    }
  }

  Future<void> _openGoogleMaps(double lat, double lon, {String? address}) async {
    String destination = '$lat,$lon';
    if (address != null && address.isNotEmpty) {
      final cleanAddr = address.replaceAll(RegExp(r'\s*\(\d+(\.\d+)?\s*km away\)'), '').trim();
      if (cleanAddr.isNotEmpty) {
        destination = Uri.encodeComponent(cleanAddr);
      }
    }
    final Uri uri = Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$destination');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _showRequestBloodModal(BuildContext context, Map<String, dynamic> donor) {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final hospitalCtrl = TextEditingController(text: 'Apollo Hospital, Chennai');
    final unitsCtrl = TextEditingController(text: '1');
    final notesCtrl = TextEditingController(text: 'Urgent requirement for ${donor['bloodGroup']} blood.');
    bool isSending = false;
    bool isLocatingHosp = false;
    double? modalHospLat;
    double? modalHospLon;
    String resolvedHospInfo = '';

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (context, setModalState) {
          return AlertDialog(
            backgroundColor: const Color(0xFF121620),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: BorderSide(color: const Color(0xFFFF3E3E).withOpacity(0.3))),
            title: Row(
              children: [
                const CircleAvatar(
                  backgroundColor: Color(0xFFFF3E3E),
                  radius: 16,
                  child: Icon(Icons.water_drop, color: Colors.white, size: 18),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Request Blood from ${donor['name']}',
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(12)),
                    child: Row(
                      children: [
                        CircleAvatar(
                          backgroundColor: const Color(0xFFFF3E3E).withOpacity(0.2),
                          child: Text(donor['bloodGroup'], style: const TextStyle(color: Color(0xFFFF3E3E), fontWeight: FontWeight.bold)),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(donor['name'], style: const TextStyle(fontWeight: FontWeight.bold, color: Colors.white)),
                              Text(
                                donor['dist'] != null
                                    ? '${donor['dist']} km away${donor['score'] != null ? ' • Match: ${donor['score']}%' : ''}'
                                    : 'Registered Donor',
                                style: const TextStyle(color: Colors.grey, fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: hospitalCtrl,
                    style: const TextStyle(color: Colors.white, fontSize: 14),
                    onChanged: (_) {
                      modalHospLat = null;
                      modalHospLon = null;
                      resolvedHospInfo = '';
                    },
                    decoration: InputDecoration(
                      labelText: 'Hospital Name / Address',
                      border: const OutlineInputBorder(),
                      suffixIcon: IconButton(
                        tooltip: 'Locate Hospital GPS',
                        icon: isLocatingHosp
                            ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                            : const Icon(Icons.search, color: Color(0xFF00D2FF)),
                        onPressed: isLocatingHosp
                            ? null
                            : () async {
                                final q = hospitalCtrl.text.trim();
                                if (q.length < 2) return;
                                setModalState(() => isLocatingHosp = true);
                                final matches = await auth.geocodeHospital(q, biasLat: auth.userLat, biasLon: auth.userLon);
                                if (!ctx.mounted) return;
                                setModalState(() {
                                  isLocatingHosp = false;
                                  if (matches.isNotEmpty) {
                                    modalHospLat = (matches.first['lat'] as num).toDouble();
                                    modalHospLon = (matches.first['lon'] as num).toDouble();
                                    resolvedHospInfo = (matches.first['name'] ?? q).toString();
                                  }
                                });
                              },
                      ),
                    ),
                  ),
                  if (modalHospLat != null && modalHospLon != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        '🏥 Hospital GPS: ${modalHospLat!.toStringAsFixed(4)}, ${modalHospLon!.toStringAsFixed(4)}',
                        style: const TextStyle(color: Colors.cyanAccent, fontSize: 11),
                      ),
                    ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: unitsCtrl,
                    keyboardType: TextInputType.number,
                    style: const TextStyle(color: Colors.white, fontSize: 14),
                    decoration: const InputDecoration(labelText: 'Units Required', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: notesCtrl,
                    style: const TextStyle(color: Colors.white, fontSize: 14),
                    decoration: const InputDecoration(labelText: 'Patient / Emergency Notes', border: OutlineInputBorder()),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: const Text('Cancel', style: TextStyle(color: Colors.grey)),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E)),
                onPressed: isSending ? null : () async {
                  setModalState(() => isSending = true);
                  try {
                    final hospName = hospitalCtrl.text.trim().isEmpty ? 'Apollo Hospital' : hospitalCtrl.text.trim();
                    if (modalHospLat == null && hospName.length >= 3) {
                      final matches = await auth.geocodeHospital(hospName, biasLat: auth.userLat, biasLon: auth.userLon);
                      if (matches.isNotEmpty) {
                        modalHospLat = (matches.first['lat'] as num).toDouble();
                        modalHospLon = (matches.first['lon'] as num).toDouble();
                      }
                    }
                    final double reqLat = auth.userLat;
                    final double reqLon = auth.userLon;
                    final double targetHospLat = modalHospLat ?? reqLat;
                    final double targetHospLon = modalHospLon ?? reqLon;
                    final body = {
                      'donorId': donor['id'],
                      'patientName': auth.user?['name'] ?? 'Patient',
                      'bloodGroup': donor['bloodGroup'],
                      'unitsRequired': int.tryParse(unitsCtrl.text) ?? 1,
                      'hospitalName': hospName,
                      'contactPhone': auth.user?['phone'] ?? '+91 98765 43210',
                      'urgency': 'Normal',
                      'additionalDetails': notesCtrl.text.trim(),
                      'coordinates': [targetHospLon, targetHospLat],
                      if (modalHospLat != null && modalHospLon != null) 'hospitalCoordinates': [modalHospLon, modalHospLat],
                      if (reqLat != 0.0 || reqLon != 0.0) ...{
                        'requesterLocation': {
                          'coordinates': [reqLon, reqLat],
                          'source': 'GPS',
                        },
                        'requesterLocationConsent': true,
                      },
                    };

                    final res = await http.post(
                      Uri.parse('${auth.apiBaseUrl}/requests/send-to-donor'),
                      headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ${auth.token}'
                      },
                      body: jsonEncode(body),
                    );

                    final data = jsonDecode(res.body);

                    if (res.statusCode == 201 && data['success'] == true) {
                      if (mounted) {
                        setState(() {
                          donor['requestStatus'] = 'Requested';
                        });
                      }

                      if (!ctx.mounted) return;
                      Navigator.of(ctx).pop();
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          backgroundColor: const Color(0xFF10B981),
                          content: Text('✅ Blood request sent to ${donor['name']}! Status: Pending'),
                        ),
                      );
                    } else {
                      final errMsg = data['message'] ?? 'Failed to send request to donor';
                      if (!ctx.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          backgroundColor: Colors.redAccent,
                          content: Text('❌ $errMsg'),
                        ),
                      );
                    }
                  } catch (e) {
                    if (!ctx.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        backgroundColor: Colors.redAccent,
                        content: Text('❌ Connection error: $e'),
                      ),
                    );
                  } finally {
                    if (ctx.mounted) {
                      setModalState(() => isSending = false);
                    }
                  }
                },
                child: isSending
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                    : const Text('SEND BLOOD REQUEST', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
              ),
            ],
          );
        },
      ),
    );
  }

  void _showDirectChatModal(BuildContext context, Map<String, dynamic> donor) {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final chatMsgCtrl = TextEditingController();
    final List<Map<String, dynamic>> chatLogs = [
      {'sender': 'system', 'text': 'Direct Real-Time Chat with ${donor['name']} (${donor['bloodGroup']})', 'time': 'Just now'},
    ];
    bool isLoadingHistory = true;
    bool isSendingMsg = false;
    final currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    final recipientId = (donor['id'] ?? donor['_id'] ?? '').toString();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            void loadChatHistory() async {
              if (recipientId.isEmpty || auth.token.isEmpty) {
                setModalState(() => isLoadingHistory = false);
                return;
              }
              try {
                final res = await http.get(
                  Uri.parse('${auth.apiBaseUrl}/chat/$recipientId'),
                  headers: {'Authorization': 'Bearer ${auth.token}'},
                );
                if (res.statusCode == 200) {
                  final data = jsonDecode(res.body);
                  if (data['success'] == true && data['messages'] != null) {
                    final List<dynamic> raw = data['messages'];
                    setModalState(() {
                      for (final m in raw) {
                        final senderObj = m['sender'];
                        final senderId = (senderObj is Map ? (senderObj['_id'] ?? senderObj['id']) : senderObj).toString();
                        final isMe = senderId == currentUserId;
                        chatLogs.add({
                          'sender': isMe ? 'user' : 'donor',
                          'text': m['text'] ?? '',
                          'time': m['createdAt'] != null ? 'Persistent' : 'Now',
                        });
                      }
                      isLoadingHistory = false;
                    });
                    return;
                  }
                }
              } catch (_) {}
              setModalState(() => isLoadingHistory = false);
            }

            if (isLoadingHistory && chatLogs.length == 1) {
              loadChatHistory();
            }

            Future<void> sendChatMessage(String text) async {
              if (text.trim().isEmpty || isSendingMsg) return;
              setModalState(() => isSendingMsg = true);
              try {
                final res = await http.post(
                  Uri.parse('${auth.apiBaseUrl}/chat/$recipientId'),
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ${auth.token}'
                  },
                  body: jsonEncode({'text': text.trim()}),
                );
                final data = jsonDecode(res.body);
                if (res.statusCode == 201 && data['success'] == true) {
                  setModalState(() {
                    chatLogs.add({'sender': 'user', 'text': text.trim(), 'time': 'Now'});
                    chatMsgCtrl.clear();
                  });
                } else {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        backgroundColor: Colors.redAccent,
                        content: Text('❌ ${data['message'] ?? 'Failed to send message'}'),
                      ),
                    );
                  }
                }
              } catch (e) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(backgroundColor: Colors.redAccent, content: Text('❌ Chat error: $e')),
                  );
                }
              } finally {
                setModalState(() => isSendingMsg = false);
              }
            }

            return Padding(
              padding: EdgeInsets.only(
                left: 16, right: 16, top: 16,
                bottom: MediaQuery.of(context).viewInsets.bottom + 16,
              ),
              child: SizedBox(
                height: 480,
                child: Column(
                  children: [
                    Container(width: 40, height: 4, decoration: BoxDecoration(color: Colors.grey[700], borderRadius: BorderRadius.circular(2))),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        CircleAvatar(
                          backgroundColor: const Color(0xFF8B5CF6).withOpacity(0.2),
                          child: Text(donor['bloodGroup'], style: const TextStyle(color: Color(0xFF8B5CF6), fontWeight: FontWeight.bold)),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(donor['name'], style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16)),
                              Text('🟢 Available • ${donor['phone']}', style: const TextStyle(color: Colors.grey, fontSize: 12)),
                            ],
                          ),
                        ),
                        IconButton(icon: const Icon(Icons.close, color: Colors.grey), onPressed: () => Navigator.of(ctx).pop()),
                      ],
                    ),
                    const Divider(color: Colors.white12),
                    Expanded(
                      child: isLoadingHistory
                          ? const Center(child: CircularProgressIndicator(color: Color(0xFF8B5CF6)))
                          : ListView.builder(
                              itemCount: chatLogs.length,
                              itemBuilder: (context, idx) {
                                final msg = chatLogs[idx];
                                final isUser = msg['sender'] == 'user';
                                final isSys = msg['sender'] == 'system';
                                if (isSys) {
                                  return Center(
                                    child: Container(
                                      margin: const EdgeInsets.symmetric(vertical: 8),
                                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                                      decoration: BoxDecoration(color: Colors.white.withOpacity(0.06), borderRadius: BorderRadius.circular(12)),
                                      child: Text(msg['text'], style: const TextStyle(color: Colors.grey, fontSize: 11)),
                                    ),
                                  );
                                }
                                return Align(
                                  alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                                  child: Container(
                                    margin: const EdgeInsets.symmetric(vertical: 4),
                                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                                    decoration: BoxDecoration(
                                      color: isUser ? const Color(0xFF8B5CF6) : const Color(0xFF1E293B),
                                      borderRadius: BorderRadius.circular(14),
                                    ),
                                    child: Text(msg['text'], style: const TextStyle(color: Colors.white, fontSize: 13)),
                                  ),
                                );
                              },
                            ),
                    ),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          'Emergency ${donor['bloodGroup']} needed at Apollo Hospital',
                          'Can you navigate to hospital now?',
                          'Thank you for donating!',
                        ].map((txt) => Padding(
                          padding: const EdgeInsets.only(right: 6, bottom: 8),
                          child: ActionChip(
                            backgroundColor: const Color(0xFF1E293B),
                            label: Text(txt, style: const TextStyle(color: Color(0xFF00D2FF), fontSize: 11)),
                            onPressed: isSendingMsg ? null : () => sendChatMessage(txt),
                          ),
                        )).toList(),
                      ),
                    ),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: chatMsgCtrl,
                            style: const TextStyle(color: Colors.white, fontSize: 14),
                            decoration: InputDecoration(
                              hintText: 'Type message to ${donor['name']}...',
                              hintStyle: const TextStyle(color: Colors.grey, fontSize: 13),
                              filled: true,
                              fillColor: const Color(0xFF1E293B),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                              contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        CircleAvatar(
                          backgroundColor: const Color(0xFF8B5CF6),
                          child: IconButton(
                            icon: isSendingMsg
                                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                                : const Icon(Icons.send, color: Colors.white, size: 18),
                            onPressed: isSendingMsg ? null : () => sendChatMessage(chatMsgCtrl.text),
                          ),
                        )
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  void _showLiveRouteModal(BuildContext context, Map<String, dynamic> donor) {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final double userLat = auth.userLat;
    final double userLon = auth.userLon;
    final double donorLat = donor['lat'] ?? 17.4420;
    final double donorLon = donor['lon'] ?? 78.4910;
    final double dist = calculateHaversineDistance(userLat, userLon, donorLat, donorLon);
    final int etaMins = (dist * 3.5).round().clamp(2, 60);

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) {
        return Padding(
          padding: const EdgeInsets.all(20.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(width: 40, height: 4, decoration: BoxDecoration(color: Colors.grey[700], borderRadius: BorderRadius.circular(2))),
              ),
              const SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.navigation, color: Color(0xFF00D2FF), size: 24),
                      const SizedBox(width: 8),
                      Text(
                        'Live Route to ${donor['name']}',
                        style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.bold),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(color: const Color(0xFF10B981).withOpacity(0.2), borderRadius: BorderRadius.circular(8)),
                    child: Text('ETA: $etaMins mins ($dist km)', style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 12)),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Container(
                height: 160,
                decoration: BoxDecoration(
                  color: const Color(0xFF0F172A),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: const Color(0xFF00D2FF).withOpacity(0.3)),
                ),
                child: Stack(
                  children: [
                    Center(
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: [
                          Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(color: const Color(0xFF3B82F6).withOpacity(0.2), shape: BoxShape.circle),
                                child: const Icon(Icons.my_location, color: Color(0xFF3B82F6), size: 28),
                              ),
                              const SizedBox(height: 4),
                              const Text('Your Location', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold)),
                              Text('${userLat.toStringAsFixed(3)}, ${userLon.toStringAsFixed(3)}', style: const TextStyle(color: Colors.grey, fontSize: 10)),
                            ],
                          ),
                          Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Row(
                                children: List.generate(6, (i) => Container(width: 6, height: 2, margin: const EdgeInsets.symmetric(horizontal: 2), color: const Color(0xFF00D2FF))),
                              ),
                              const SizedBox(height: 4),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(color: const Color(0xFF00D2FF).withOpacity(0.15), borderRadius: BorderRadius.circular(6)),
                                child: Text('$dist km', style: const TextStyle(color: Color(0xFF00D2FF), fontSize: 10, fontWeight: FontWeight.bold)),
                              ),
                            ],
                          ),
                          Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(color: const Color(0xFFFF3E3E).withOpacity(0.2), shape: BoxShape.circle),
                                child: const Icon(Icons.person_pin_circle, color: Color(0xFFFF3E3E), size: 28),
                              ),
                              const SizedBox(height: 4),
                              Text('${donor['name']}', style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold)),
                              Text('${donorLat.toStringAsFixed(3)}, ${donorLon.toStringAsFixed(3)}', style: const TextStyle(color: Colors.grey, fontSize: 10)),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              const Text('Turn-by-Turn Route Guidance:', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
              const SizedBox(height: 8),
              _buildRouteStep('1', 'Head east towards Main Rd', '0.4 km'),
              _buildRouteStep('2', 'Turn right near Metro Station', '0.8 km'),
              _buildRouteStep('3', 'Arrive at ${donor['name']} location (${donor['address']})', '0.3 km'),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(color: Color(0xFF00D2FF)),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                      ),
                      icon: const Icon(Icons.map, color: Color(0xFF00D2FF), size: 18),
                      label: const Text('Open in Google Maps', style: TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.bold)),
                      onPressed: () => _openGoogleMaps(donorLat, donorLon, address: donor['address']),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildRouteStep(String stepNum, String title, String distance) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          CircleAvatar(radius: 10, backgroundColor: const Color(0xFF00D2FF).withOpacity(0.2), child: Text(stepNum, style: const TextStyle(color: Color(0xFF00D2FF), fontSize: 10, fontWeight: FontWeight.bold))),
          const SizedBox(width: 10),
          Expanded(child: Text(title, style: const TextStyle(color: Colors.grey, fontSize: 12))),
          Text(distance, style: const TextStyle(color: Colors.white70, fontSize: 11, fontWeight: FontWeight.bold)),
        ],
      ),
    );
  }

  @override
  void dispose() {
    searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    if (!auth.isUser) {
      return Scaffold(
        appBar: AppBar(title: const Text('👥 Nearby Blood Donors')),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24.0),
            child: Text(
              'Nearby Blood Donors is available only for Request Blood User accounts.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 14),
            ),
          ),
        ),
      );
    }
    final query = searchController.text.toLowerCase();

    final filtered = allDonors.where((d) {
      if (selectedGroup != 'All' && d['bloodGroup'] != selectedGroup) return false;
      final double? dist = d['dist'] is num ? (d['dist'] as num).toDouble() : null;
      if (dist != null && dist > maxDistance) return false;
      if (availableOnly && d['isAvailable'] != true) return false;
      if (query.isNotEmpty) {
        final name = (d['name'] ?? '').toString().toLowerCase();
        final addr = (d['address'] ?? '').toString().toLowerCase();
        if (!name.contains(query) && !addr.contains(query)) return false;
      }
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('👥 Nearby Blood Donors'),
        actions: [
          IconButton(
            icon: const Icon(Icons.my_location),
            onPressed: () async {
              await auth.updateRequesterLiveLocation(context);
              fetchDonors();
            },
          )
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Card(
              color: const Color(0xFF1E293B),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  children: [
                    TextField(
                      controller: searchController,
                      onChanged: (_) => setState(() {}),
                      decoration: const InputDecoration(
                        hintText: 'Search donor name or area...',
                        prefixIcon: Icon(Icons.search),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: selectedGroup,
                            decoration: const InputDecoration(labelText: 'Blood Group'),
                            items: ['All', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                                .map((bg) => DropdownMenuItem(value: bg, child: Text(bg)))
                                .toList(),
                            onChanged: (val) {
                              setState(() => selectedGroup = val!);
                              fetchDonors();
                            },
                          ),
                        ),
                        const SizedBox(width: 12),
                        Row(
                          children: [
                            Switch(
                              value: availableOnly,
                              activeColor: Colors.greenAccent,
                              onChanged: (val) {
                                setState(() => availableOnly = val);
                                fetchDonors();
                              },
                            ),
                            const Text('Available', style: TextStyle(fontSize: 12)),
                          ],
                        )
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Text('Max Radius: ${maxDistance.toInt()} km', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                        Expanded(
                          child: Slider(
                            value: maxDistance,
                            min: 1.0,
                            max: 50.0,
                            activeColor: const Color(0xFFFF3E3E),
                            onChanged: (val) => setState(() => maxDistance = val),
                            onChangeEnd: (_) => fetchDonors(),
                          ),
                        )
                      ],
                    )
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                'Found ${filtered.length} Compatible Donors',
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
            ),
            const SizedBox(height: 10),
            isLoading
                ? const Padding(
                    padding: EdgeInsets.all(32.0),
                    child: Center(child: Text('Loading data...', style: TextStyle(color: Colors.grey))),
                  )
                : errorMsg.isNotEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(24.0),
                        child: Column(
                          children: [
                            Text(errorMsg, textAlign: TextAlign.center, style: const TextStyle(color: Colors.redAccent, fontSize: 13)),
                            const SizedBox(height: 10),
                            ElevatedButton(
                              onPressed: fetchDonors,
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      )
                    : filtered.isEmpty
                        ? const Padding(
                            padding: EdgeInsets.all(32.0),
                            child: Center(
                              child: Text(
                                'No verified available donors found',
                                style: TextStyle(color: Colors.grey, fontSize: 14),
                              ),
                            ),
                          )
                        : ListView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: filtered.length,
                        itemBuilder: (context, index) {
                final d = filtered[index];
                return Card(
                  color: const Color(0xFF121620),
                  margin: const EdgeInsets.only(bottom: 14),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: BorderSide(
                      color: d['requestStatus'] == 'Requested' ? const Color(0xFFFF3E3E) : Colors.white.withOpacity(0.08),
                      width: d['requestStatus'] == 'Requested' ? 1.5 : 1.0,
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(14.0),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            CircleAvatar(
                              radius: 24,
                              backgroundColor: const Color(0xFFFF3E3E).withOpacity(0.2),
                              child: Text(
                                d['bloodGroup'],
                                style: const TextStyle(color: Color(0xFFFF3E3E), fontWeight: FontWeight.bold),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    d['name'],
                                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    '📍 ${d['address']}',
                                    style: const TextStyle(fontSize: 12, color: Colors.grey),
                                  ),
                                ],
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: Colors.cyan.withOpacity(0.2),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                d['score'] != null
                                    ? '${d['score']}% Match'
                                    : (d['dist'] != null ? '${d['dist']} km' : 'Area Only'),
                                style: const TextStyle(color: Colors.cyanAccent, fontWeight: FontWeight.bold, fontSize: 11),
                              ),
                            )
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              d['requestStatus'] == 'Requested'
                                  ? '⏳ Request Sent & Pending'
                                  : (d['isAvailable'] ? '🟢 Status: Available' : '🟡 Status: Busy'),
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: d['requestStatus'] == 'Requested'
                                    ? const Color(0xFFFF3E3E)
                                    : (d['isAvailable'] ? Colors.greenAccent : Colors.orangeAccent),
                              ),
                            ),
                            ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: d['requestStatus'] == 'Requested' ? const Color(0xFF334155) : const Color(0xFFFF3E3E),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                              ),
                              icon: Icon(d['requestStatus'] == 'Requested' ? Icons.check : Icons.water_drop, size: 15),
                              label: Text(
                                d['requestStatus'] == 'Requested' ? 'Requested' : 'Request Blood',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                              ),
                              onPressed: d['requestStatus'] == 'Requested' ? null : () => _showRequestBloodModal(context, d),
                            ),
                          ],
                        ),
                        const Divider(color: Colors.white10, height: 16),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          children: [
                            ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: d['phone'] != null ? const Color(0xFF10B981) : const Color(0xFF1E293B),
                                foregroundColor: d['phone'] != null ? Colors.white : Colors.grey,
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              ),
                              icon: Icon(d['phone'] != null ? Icons.phone : Icons.lock, size: 14),
                              label: Text(d['phone'] != null ? 'Call' : 'After Accept', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                              onPressed: d['phone'] != null ? () => _contactDonor(d['phone'].toString()) : null,
                            ),
                            ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF8B5CF6),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              ),
                              icon: const Icon(Icons.chat_bubble_outline, size: 14),
                              label: const Text('Chat / SMS', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                              onPressed: () => _showDirectChatModal(context, d),
                            ),
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                side: BorderSide(color: (d['lat'] != null && d['lon'] != null) ? const Color(0xFF00D2FF) : Colors.white24),
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              ),
                              icon: Icon(Icons.directions, size: 14, color: (d['lat'] != null && d['lon'] != null) ? const Color(0xFF00D2FF) : Colors.grey),
                              label: Text(
                                (d['lat'] != null && d['lon'] != null) ? 'Route' : 'GPS Private',
                                style: TextStyle(color: (d['lat'] != null && d['lon'] != null) ? const Color(0xFF00D2FF) : Colors.grey, fontSize: 11, fontWeight: FontWeight.bold),
                              ),
                              onPressed: (d['lat'] != null && d['lon'] != null) ? () => _showLiveRouteModal(context, d) : null,
                            ),
                          ],
                        )
                      ],
                    ),
                  ),
                );
              },
            )
          ],
        ),
      ),
    );
  }
}

// Helper: Calculate Haversine distance in kilometers between two GPS coordinates
double calculateHaversineDistance(double lat1, double lon1, double lat2, double lon2) {
  const double r = 6371.0; // Earth's radius in kilometers
  final double dLat = (lat2 - lat1) * (math.pi / 180.0);
  final double dLon = (lon2 - lon1) * (math.pi / 180.0);
  final double a = math.sin(dLat / 2) * math.sin(dLat / 2) +
      math.cos(lat1 * (math.pi / 180.0)) *
          math.cos(lat2 * (math.pi / 180.0)) *
          math.sin(dLon / 2) * math.sin(dLon / 2);
  final double c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
  return double.parse((r * c).toStringAsFixed(1));
}

Future<void> launchMapsDirections(double? lat, double? lon, {String? address}) async {
  String destination = '';
  if (lat != null && lon != null && (lat != 0.0 || lon != 0.0)) {
    destination = '$lat,$lon';
  }
  if (address != null && address.isNotEmpty) {
    final cleanAddr = address.replaceAll(RegExp(r'\s*\(\d+(\.\d+)?\s*km away\)'), '').trim();
    if (cleanAddr.isNotEmpty) {
      destination = Uri.encodeComponent(cleanAddr);
    }
  }
  if (destination.isEmpty) return;
  final Uri uri = Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$destination');
  if (await canLaunchUrl(uri)) {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}

// Open Marker / Request Preview Card Modal
void showBloodRequestPreviewModal(
  BuildContext context,
  Map<String, dynamic> req, {
  VoidCallback? onCancelRequest,
  VoidCallback? onTrackRequest,
  VoidCallback? onConfirmBloodReceived,
  VoidCallback? onReportNotReceived,
  Future<void> Function()? onAcceptHelp,
}) {
  final auth = Provider.of<AuthProvider>(context, listen: false);
  final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
  final String reqId = (req['id'] ?? req['_id'] ?? '').toString();
  final String requesterId = (req['requesterId'] ?? '').toString();
  final String targetDonorId = (req['targetDonorId'] ?? '').toString();
  final String acceptedDonorId = (req['acceptedDonorId'] ?? '').toString();
  final String acceptedDonorName = (req['acceptedDonorName'] ?? '').toString();
  final String reqStatus = (req['status'] ?? 'Pending').toString();
  final cv = req['completionVerification'] is Map
      ? Map<String, dynamic>.from(req['completionVerification'] as Map)
      : <String, dynamic>{};
  final String patientConfirmState = (cv['patientConfirmationStatus'] ?? '').toString();
  final bool isPatientConfirmed =
      reqStatus == 'Patient Confirmed' || reqStatus == 'Completed' || patientConfirmState == 'Patient Confirmed';
  final bool isNotReceived = reqStatus == 'Not Received' || patientConfirmState == 'Not Received';

  final bool isOwnRequest = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
  final bool isAcceptedStage = (reqStatus == 'Accepted' || reqStatus == 'Collected') && acceptedDonorId.isNotEmpty;
  final bool canAcceptAsDonor = auth.isDonor &&
      !isOwnRequest &&
      reqStatus == 'Pending' &&
      acceptedDonorId.isEmpty &&
      (targetDonorId.isEmpty || targetDonorId == currentUserId);

  showModalBottomSheet(
    context: context,
    backgroundColor: const Color(0xFF121620),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    isScrollControlled: true,
    builder: (ctx) {
      final isCritical = req['urgency'] == 'Critical' || req['urgency'] == 'Emergency';
      final statusColor = reqStatus == 'Accepted'
          ? Colors.greenAccent
          : reqStatus == 'Completed'
              ? Colors.blueAccent
              : reqStatus == 'Cancelled' || reqStatus == 'Rejected'
                  ? Colors.redAccent
                  : Colors.orangeAccent;

      final double? reqLat = req['lat'] is num ? (req['lat'] as num).toDouble() : null;
      final double? reqLon = req['lon'] is num ? (req['lon'] as num).toDouble() : null;

      return Padding(
        padding: const EdgeInsets.all(20.0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: Colors.grey[700],
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    CircleAvatar(
                      radius: 22,
                      backgroundColor: isCritical ? const Color(0xFFB91C1C) : const Color(0xFFEA580C),
                      child: Text(
                        req['bloodGroup'] ?? 'O+',
                        style: const TextStyle(fontWeight: FontWeight.bold, color: Colors.white, fontSize: 16),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Requester: ${req['patientName'] ?? 'Emergency Patient'}',
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: Colors.white),
                        ),
                        Text(
                          'Requested: ${req['requestedTime'] ?? 'Recent'}',
                          style: const TextStyle(fontSize: 12, color: Colors.grey),
                        ),
                      ],
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: statusColor.withOpacity(0.2),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: statusColor.withOpacity(0.5)),
                  ),
                  child: Text(
                    reqStatus,
                    style: TextStyle(color: statusColor, fontWeight: FontWeight.bold, fontSize: 12),
                  ),
                ),
              ],
            ),
            const Divider(color: Colors.white10, height: 24),

            // Grid of Details
            Wrap(
              runSpacing: 10,
              spacing: 20,
              children: [
                _buildModalDetailItem('Blood Group', req['bloodGroup'] ?? 'O+', Colors.redAccent),
                _buildModalDetailItem('Units Required', '${req['unitsRequired'] ?? 1} Units', Colors.white),
                _buildModalDetailItem('Location', req['locationName'] ?? 'Hospital Location', Colors.cyanAccent),
                _buildModalDetailItem('Distance', '${req['distance'] ?? 0.0} km', Colors.greenAccent),
                _buildModalDetailItem('Hospital', req['hospitalName'] ?? 'Hospital', Colors.white70),
                _buildModalDetailItem('Urgency', req['urgency'] ?? 'Normal', isCritical ? Colors.redAccent : Colors.orangeAccent),
              ],
            ),
            const SizedBox(height: 20),

            // Role & Status-Aware Action Buttons
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Colors.white30),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: () {
                          Navigator.pop(ctx);
                          showDialog(
                            context: context,
                            builder: (dCtx) => AlertDialog(
                              backgroundColor: const Color(0xFF1E293B),
                              title: Text('Case Details: ${req['patientName'] ?? 'Patient'}'),
                              content: Text(
                                'Blood Group: ${req['bloodGroup'] ?? 'O+'}\n'
                                'Units Needed: ${req['unitsRequired'] ?? 1}\n'
                                'Hospital: ${req['hospitalName'] ?? 'Hospital'}\n'
                                'Address: ${req['locationName'] ?? ''}\n'
                                'Distance: ${req['distance'] ?? 0.0} km away\n'
                                'Urgency Level: ${req['urgency'] ?? 'Normal'}\n'
                                'Status: $reqStatus'
                                '${acceptedDonorName.isNotEmpty ? '\nAssigned Donor: $acceptedDonorName' : ''}',
                                style: const TextStyle(color: Colors.white70),
                              ),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(dCtx),
                                  child: const Text('Close'),
                                )
                              ],
                            ),
                          );
                        },
                        icon: const Icon(Icons.info_outline, size: 18),
                        label: const Text('View Details'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF00D2FF),
                          side: const BorderSide(color: Color(0xFF00D2FF)),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: () {
                          Navigator.pop(ctx);
                          if (onTrackRequest != null) {
                            onTrackRequest();
                          } else {
                            showModalBottomSheet(
                              context: context,
                              isScrollControlled: true,
                              backgroundColor: const Color(0xFF121620),
                              shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
                              builder: (_) => _TrackDonorLiveSheet(requestSummary: req),
                            );
                          }
                        },
                        icon: const Icon(Icons.location_searching, size: 18),
                        label: const Text('Track Request'),
                      ),
                    ),
                  ],
                ),
                if (isOwnRequest && reqStatus == 'Pending' && onCancelRequest != null) ...[
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFFFF3E3E),
                      side: const BorderSide(color: Color(0xFFFF3E3E)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    onPressed: () {
                      Navigator.pop(ctx);
                      onCancelRequest();
                    },
                    icon: const Icon(Icons.cancel_outlined, size: 18),
                    label: const Text('Cancel Request', style: TextStyle(fontWeight: FontWeight.bold)),
                  ),
                ],
                if (canAcceptAsDonor) ...[
                  const SizedBox(height: 10),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFFF3E3E),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    onPressed: () async {
                      Navigator.pop(ctx);
                      if (onAcceptHelp != null) {
                        await onAcceptHelp();
                        return;
                      }
                      if (reqId.isEmpty || auth.token.isEmpty) return;
                      try {
                        final Uri uri = targetDonorId.isNotEmpty
                            ? Uri.parse('${auth.apiBaseUrl}/requests/$reqId/donor-respond')
                            : Uri.parse('${auth.apiBaseUrl}/requests/$reqId/accept');
                        final res = await http.post(
                          uri,
                          headers: {
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ${auth.token}',
                          },
                          body: targetDonorId.isNotEmpty ? jsonEncode({'action': 'accept'}) : null,
                        );
                        final data = jsonDecode(res.body);
                        if (!context.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text((data['message'] ?? (res.statusCode == 200 ? 'Blood request accepted successfully.' : 'Unable to accept request.')).toString()),
                            backgroundColor: res.statusCode == 200 && data['success'] == true ? const Color(0xFF10B981) : const Color(0xFFDC2626),
                          ),
                        );
                        if (res.statusCode == 200 && data['success'] == true && context.mounted) {
                          await auth.startLiveLocationSharing(context);
                        }
                      } catch (_) {
                        if (!context.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Network error accepting blood request.'),
                            backgroundColor: Color(0xFFDC2626),
                          ),
                        );
                      }
                    },
                    icon: const Icon(Icons.favorite, size: 18),
                    label: const Text('I Can Help'),
                  ),
                ],
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.cyanAccent,
                          disabledForegroundColor: Colors.grey.withOpacity(0.5),
                          side: BorderSide(color: isAcceptedStage ? Colors.cyanAccent : Colors.white12),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: isAcceptedStage
                            ? () {
                                Navigator.pop(ctx);
                                final peerId = isOwnRequest ? acceptedDonorId : requesterId;
                                final peerName = isOwnRequest
                                    ? (acceptedDonorName.isNotEmpty ? acceptedDonorName : 'Assigned Donor')
                                    : (req['requesterName'] ?? req['patientName'] ?? 'Requester').toString();
                                openRequestChatModal(context, peerId, peerName, (req['bloodGroup'] ?? 'O+').toString());
                              }
                            : null,
                        icon: const Icon(Icons.chat_bubble_outline, size: 18),
                        label: const Text('Chat'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.greenAccent,
                          disabledForegroundColor: Colors.grey.withOpacity(0.5),
                          side: BorderSide(color: isAcceptedStage ? Colors.greenAccent : Colors.white12),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                        onPressed: isAcceptedStage
                            ? () {
                                Navigator.pop(ctx);
                                launchMapsDirections(reqLat, reqLon, address: (req['locationName'] ?? req['hospitalName'])?.toString());
                              }
                            : null,
                        icon: const Icon(Icons.directions, size: 18),
                        label: const Text('Get Directions'),
                      ),
                    ),
                  ],
                ),
                if (isOwnRequest && isAcceptedStage && !isPatientConfirmed && !isNotReceived && onConfirmBloodReceived != null) ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 12),
                          ),
                          onPressed: () {
                            Navigator.pop(ctx);
                            onConfirmBloodReceived();
                          },
                          icon: const Icon(Icons.verified, size: 18),
                          label: const Text('Confirm Blood Received', style: TextStyle(fontWeight: FontWeight.bold)),
                        ),
                      ),
                      if (onReportNotReceived != null) ...[
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFEF4444),
                              side: const BorderSide(color: Color(0xFFEF4444)),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                            ),
                            onPressed: () {
                              Navigator.pop(ctx);
                              onReportNotReceived();
                            },
                            icon: const Icon(Icons.cancel_outlined, size: 18),
                            label: const Text('Not Received', style: TextStyle(fontWeight: FontWeight.bold)),
                          ),
                        ),
                      ],
                    ],
                  ),
                ],
                if (!isAcceptedStage) ...[
                  const SizedBox(height: 8),
                  const Text(
                    'Chat and Get Directions unlock automatically once a donor accepts this request.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 11, color: Colors.grey),
                  ),
                ],
              ],
            )
          ],
        ),
      );
    },
  );
}

Widget _buildModalDetailItem(String label, String value, Color valueColor) {
  return SizedBox(
    width: 140,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
        const SizedBox(height: 2),
        Text(value, style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: valueColor)),
      ],
    ),
  );
}

// Shared helper: Format request timestamp for display cards
String formatRequestTimestamp(dynamic rawCreatedAt) {
  if (rawCreatedAt == null) return 'Recent';
  try {
    final dt = DateTime.parse(rawCreatedAt.toString()).toLocal();
    final hour = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
    final min = dt.minute.toString().padLeft(2, '0');
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    return '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')} $hour:$min $ampm';
  } catch (_) {
    return 'Recent';
  }
}

// Shared helper: Open real MongoDB-backed peer chat modal between assigned donor and requester
void openRequestChatModal(BuildContext context, String peerId, String peerName, String bloodGroup) {
  if (peerId.isEmpty) return;
  final auth = Provider.of<AuthProvider>(context, listen: false);
  final chatCtrl = TextEditingController();
  final List<Map<String, dynamic>> messages = [];
  bool isLoadingMsgs = true;
  bool isSending = false;
  final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();

  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: const Color(0xFF121620),
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (ctx) => StatefulBuilder(
      builder: (context, setModalState) {
        void loadHistory() async {
          try {
            final res = await http.get(
              Uri.parse('${auth.apiBaseUrl}/chat/$peerId'),
              headers: {'Authorization': 'Bearer ${auth.token}'},
            );
            final data = jsonDecode(res.body);
            if (res.statusCode == 200 && data['success'] == true && data['messages'] is List) {
              setModalState(() {
                messages.clear();
                for (final m in (data['messages'] as List<dynamic>)) {
                  final s = m['sender'];
                  final sId = (s is Map ? (s['_id'] ?? s['id']) : s).toString();
                  messages.add({
                    'isMe': sId == currentUserId,
                    'text': (m['text'] ?? '').toString(),
                  });
                }
                isLoadingMsgs = false;
              });
              return;
            }
          } catch (_) {}
          setModalState(() => isLoadingMsgs = false);
        }

        if (isLoadingMsgs && messages.isEmpty) {
          loadHistory();
        }

        Future<void> sendMsg() async {
          final text = chatCtrl.text.trim();
          if (text.isEmpty || isSending) return;
          setModalState(() => isSending = true);
          try {
            final res = await http.post(
              Uri.parse('${auth.apiBaseUrl}/chat/$peerId'),
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ${auth.token}',
              },
              body: jsonEncode({'text': text}),
            );
            final data = jsonDecode(res.body);
            if (res.statusCode == 201 && data['success'] == true) {
              setModalState(() {
                messages.add({'isMe': true, 'text': text});
                chatCtrl.clear();
              });
            }
          } catch (_) {} finally {
            setModalState(() => isSending = false);
          }
        }

        return Padding(
          padding: EdgeInsets.only(left: 16, right: 16, top: 16, bottom: MediaQuery.of(context).viewInsets.bottom + 16),
          child: SizedBox(
            height: 440,
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('💬 Chat with $peerName ($bloodGroup)', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
                    IconButton(icon: const Icon(Icons.close, color: Colors.grey), onPressed: () => Navigator.of(ctx).pop()),
                  ],
                ),
                const Divider(color: Colors.white12),
                Expanded(
                  child: isLoadingMsgs
                      ? const Center(child: CircularProgressIndicator(color: Color(0xFF8B5CF6)))
                      : messages.isEmpty
                          ? const Center(child: Text('No messages yet. Say hello!', style: TextStyle(color: Colors.grey)))
                          : ListView.builder(
                              itemCount: messages.length,
                              itemBuilder: (_, idx) {
                                final m = messages[idx];
                                final bool isMe = m['isMe'] == true;
                                return Align(
                                  alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                                  child: Container(
                                    margin: const EdgeInsets.symmetric(vertical: 4),
                                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                    decoration: BoxDecoration(
                                      color: isMe ? const Color(0xFF8B5CF6) : const Color(0xFF1E293B),
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Text(m['text'] ?? '', style: const TextStyle(color: Colors.white, fontSize: 13)),
                                  ),
                                );
                              },
                            ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: chatCtrl,
                        style: const TextStyle(color: Colors.white),
                        decoration: InputDecoration(
                          hintText: 'Type message...',
                          hintStyle: const TextStyle(color: Colors.grey),
                          filled: true,
                          fillColor: const Color(0xFF0A0C10),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF8B5CF6), foregroundColor: Colors.white),
                      onPressed: isSending ? null : sendMsg,
                      child: const Icon(Icons.send, size: 18),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

// Shared helper: Normalize raw MongoDB request map for card UIs
Map<String, dynamic> normalizeBloodRequestMap(Map<String, dynamic> r, String currentUserId, double userLat, double userLon) {
  final id = (r['_id'] ?? r['id'] ?? '').toString();
  double? reqLat;
  double? reqLon;
  if (r['hospitalLocation'] != null && r['hospitalLocation']['coordinates'] != null) {
    final coords = r['hospitalLocation']['coordinates'];
    if (coords is List && coords.length >= 2) {
      final lonVal = (coords[0] as num).toDouble();
      final latVal = (coords[1] as num).toDouble();
      if (latVal != 0.0 || lonVal != 0.0) {
        reqLon = lonVal;
        reqLat = latVal;
      }
    }
  }

  final double dist = (r['distanceKm'] is num)
      ? (r['distanceKm'] as num).toDouble()
      : (reqLat != null && reqLon != null
          ? double.parse(calculateHaversineDistance(userLat, userLon, reqLat, reqLon).toStringAsFixed(1))
          : 0.0);

  String accDonorId = '';
  String accDonorName = '';
  String accDonorBloodGroup = '';
  bool accDonorConsent = false;
  double? accDonorLat;
  double? accDonorLon;
  String accDonorUpdatedAt = '';
  if (r['acceptedDonor'] is Map) {
    final accMap = r['acceptedDonor'] as Map;
    accDonorId = (accMap['_id'] ?? accMap['id'] ?? '').toString();
    accDonorName = (accMap['name'] ?? '').toString();
    accDonorBloodGroup = (accMap['bloodGroup'] ?? '').toString();
    accDonorConsent = accMap['locationConsent'] == true;
    accDonorUpdatedAt = (accMap['locationUpdatedAt'] ?? '').toString();
    if (accDonorConsent && accMap['location'] is Map && accMap['location']['coordinates'] is List) {
      final dCoords = accMap['location']['coordinates'] as List;
      if (dCoords.length >= 2 && dCoords[0] is num && dCoords[1] is num) {
        final dLon = (dCoords[0] as num).toDouble();
        final dLat = (dCoords[1] as num).toDouble();
        if (dLat != 0.0 || dLon != 0.0) {
          accDonorLat = dLat;
          accDonorLon = dLon;
        }
      }
    }
  } else if (r['acceptedDonor'] != null) {
    accDonorId = r['acceptedDonor'].toString();
  }
  if (accDonorName.isEmpty && r['acceptedDonors'] != null && (r['acceptedDonors'] as List).isNotEmpty) {
    final acc = r['acceptedDonors'][0];
    if (acc['donor'] != null && acc['donor'] is Map) {
      final dMap = acc['donor'] as Map;
      accDonorId = (dMap['_id'] ?? dMap['id'] ?? accDonorId).toString();
      accDonorName = (dMap['name'] ?? '').toString();
      accDonorBloodGroup = (dMap['bloodGroup'] ?? accDonorBloodGroup).toString();
      accDonorConsent = dMap['locationConsent'] == true;
      accDonorUpdatedAt = (dMap['locationUpdatedAt'] ?? accDonorUpdatedAt).toString();
      if (accDonorConsent && dMap['location'] is Map && dMap['location']['coordinates'] is List) {
        final dCoords = dMap['location']['coordinates'] as List;
        if (dCoords.length >= 2 && dCoords[0] is num && dCoords[1] is num) {
          final dLon = (dCoords[0] as num).toDouble();
          final dLat = (dCoords[1] as num).toDouble();
          if (dLat != 0.0 || dLon != 0.0) {
            accDonorLat = dLat;
            accDonorLon = dLon;
          }
        }
      }
    }
  }

  double? requesterGpsLat;
  double? requesterGpsLon;
  final bool requesterConsent = r['requesterLocationConsent'] == true;
  if (r['requesterLocation'] is Map && r['requesterLocation']['coordinates'] is List) {
    final rqCoords = r['requesterLocation']['coordinates'] as List;
    if (rqCoords.length >= 2 && rqCoords[0] is num && rqCoords[1] is num) {
      final rqLon = (rqCoords[0] as num).toDouble();
      final rqLat = (rqCoords[1] as num).toDouble();
      if (rqLat != 0.0 || rqLon != 0.0) {
        requesterGpsLat = rqLat;
        requesterGpsLon = rqLon;
      }
    }
  } else if (r['requester'] is Map && r['requester']['location'] is Map && r['requester']['location']['coordinates'] is List) {
    final rqCoords = r['requester']['location']['coordinates'] as List;
    if (rqCoords.length >= 2 && rqCoords[0] is num && rqCoords[1] is num) {
      final rqLon = (rqCoords[0] as num).toDouble();
      final rqLat = (rqCoords[1] as num).toDouble();
      if (rqLat != 0.0 || rqLon != 0.0) {
        requesterGpsLat = rqLat;
        requesterGpsLon = rqLon;
      }
    }
  }

  String targetDonorId = '';
  String targetDonorName = '';
  if (r['targetDonor'] != null) {
    if (r['targetDonor'] is Map) {
      targetDonorId = (r['targetDonor']['_id'] ?? r['targetDonor']['id'] ?? '').toString();
      targetDonorName = (r['targetDonor']['name'] ?? '').toString();
    } else {
      targetDonorId = r['targetDonor'].toString();
    }
  }

  String requesterId = '';
  if (r['requester'] != null) {
    if (r['requester'] is Map) {
      requesterId = (r['requester']['_id'] ?? r['requester']['id'] ?? '').toString();
    } else {
      requesterId = r['requester'].toString();
    }
  }

  final bool isTargetedToMe = currentUserId.isNotEmpty && targetDonorId == currentUserId;
  final bool isAcceptedByMe = currentUserId.isNotEmpty && accDonorId == currentUserId;

  final List<Map<String, dynamic>> acceptedDonorsList = [];
  if (r['acceptedDonors'] is List) {
    for (final rawEntry in (r['acceptedDonors'] as List)) {
      if (rawEntry is! Map) continue;
      final dObj = rawEntry['donor'];
      String dId = '';
      String dName = '';
      String dBlood = '';
      if (dObj is Map) {
        dId = (dObj['_id'] ?? dObj['id'] ?? '').toString();
        dName = (dObj['name'] ?? '').toString();
        dBlood = (dObj['bloodGroup'] ?? '').toString();
      } else if (dObj != null) {
        dId = dObj.toString();
      }
      if (dId.isNotEmpty && !acceptedDonorsList.any((e) => e['id'] == dId)) {
        acceptedDonorsList.add({
          'id': dId,
          'name': dName.isNotEmpty ? dName : 'Assigned Donor',
          'bloodGroup': dBlood,
          'status': (rawEntry['status'] ?? 'Accepted').toString(),
          'acceptedAt': (rawEntry['acceptedAt'] ?? '').toString(),
        });
      }
    }
  }
  if (accDonorId.isNotEmpty && !acceptedDonorsList.any((e) => e['id'] == accDonorId)) {
    acceptedDonorsList.insert(0, {
      'id': accDonorId,
      'name': accDonorName.isNotEmpty ? accDonorName : 'Assigned Donor',
      'bloodGroup': accDonorBloodGroup,
      'status': (r['status'] ?? 'Accepted').toString(),
      'acceptedAt': (r['acceptedAt'] ?? '').toString(),
    });
  }

  return {
    'id': id,
    'patientName': r['patientName'] ?? 'Emergency Patient',
    'requesterName': (r['requester'] is Map ? r['requester']['name'] : r['patientName']) ?? 'Requester',
    'bloodGroup': r['bloodGroup'] ?? 'O+',
    'unitsRequired': r['unitsRequired'] ?? 1,
    'urgency': r['urgency'] ?? 'Normal',
    'hospitalName': r['hospitalName'] ?? 'Hospital',
    'locationName': r['hospitalAddress'] ?? r['readableAddress'] ?? r['hospitalName'] ?? 'Hospital Location',
    'status': r['status'] ?? 'Pending',
    'distance': dist,
    'aiMatchPercentage': r['aiMatchPercentage'],
    'donorEligibleToMatch': r['donorEligibleToMatch'] == true,
    'contactPhone': r['contactPhone'] ?? '',
    'notes': r['additionalDetails'] ?? 'Urgent requirement for blood.',
    'requestedTime': formatRequestTimestamp(r['createdAt']),
    'acceptedDonorId': accDonorId,
    'acceptedDonorName': accDonorName,
    'acceptedDonorBloodGroup': accDonorBloodGroup,
    'acceptedDonorsList': acceptedDonorsList,
    'targetDonorId': targetDonorId,
    'targetDonorName': targetDonorName,
    'requesterId': requesterId,
    'requesterLat': requesterGpsLat,
    'requesterLon': requesterGpsLon,
    'requesterLocationConsent': requesterConsent,
    'acceptedDonorLat': accDonorLat,
    'acceptedDonorLon': accDonorLon,
    'acceptedDonorLocationConsent': accDonorConsent,
    'acceptedDonorLocationUpdatedAt': accDonorUpdatedAt,
    'isTargetedToMe': isTargetedToMe,
    'isAcceptedByMe': isAcceptedByMe,
    'isSOS': r['isSOS'] == true,
    'sosActivatedAt': r['sosActivatedAt']?.toString() ?? '',
    'sosExpiresAt': r['sosExpiresAt']?.toString() ?? '',
    'acceptedAt': r['acceptedAt']?.toString() ?? '',
    'confirmedAt': r['confirmedAt']?.toString() ?? '',
    'completionVerification': r['completionVerification'] is Map ? Map<String, dynamic>.from(r['completionVerification']) : <String, dynamic>{},
    'lat': reqLat,
    'lon': reqLon,
  };
}

// 7. Nearby Blood Requests Screen (DONOR ONLY — Haversine Sorting, Filter Controls, Accept/Reject)
class NearbyRequestsTab extends StatefulWidget {
  const NearbyRequestsTab({super.key});

  @override
  State<NearbyRequestsTab> createState() => _NearbyRequestsTabState();
}

class _NearbyRequestsTabState extends State<NearbyRequestsTab> {
  String selectedBloodGroup = 'All';
  String selectedUrgency = 'All';
  String selectedStatus = 'All';
  double maxDistanceKm = 30.0;

  List<Map<String, dynamic>> requestsList = [];
  Map<String, dynamic>? donorEligibility;
  bool isLoading = false;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.user?['eligibility'] is Map) {
      donorEligibility = Map<String, dynamic>.from(auth.user!['eligibility'] as Map);
    }
    if (auth.isDonor) {
      fetchRequests();
      _refreshTimer = Timer.periodic(const Duration(seconds: 8), (_) => fetchRequests());
    }
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> fetchRequests() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (!auth.isDonor || auth.token.isEmpty) return;
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    try {
      try {
        final eligRes = await http.get(
          Uri.parse('${auth.apiBaseUrl}/donations/eligibility'),
          headers: {'Authorization': 'Bearer ${auth.token}'},
        );
        if (eligRes.statusCode == 200) {
          final eligData = jsonDecode(eligRes.body);
          if (mounted && eligData['success'] == true && eligData['eligibility'] is Map) {
            setState(() {
              donorEligibility = Map<String, dynamic>.from(eligData['eligibility'] as Map);
            });
          }
        }
      } catch (_) {}
      final List<dynamic> combinedRaw = [];
      bool anySuccess = false;

      final responses = await Future.wait([
        http.get(
          Uri.parse('${auth.apiBaseUrl}/requests/active?includeAssigned=true'),
          headers: {'Authorization': 'Bearer ${auth.token}'},
        ),
        http.get(
          Uri.parse('${auth.apiBaseUrl}/requests/donor-matched?radius=${maxDistanceKm.toInt()}'),
          headers: {'Authorization': 'Bearer ${auth.token}'},
        ),
      ]);
      final activeData = jsonDecode(responses[0].body);
      final matchedData = jsonDecode(responses[1].body);
      if (activeData['success'] == true && activeData['requests'] is List) {
        anySuccess = true;
        combinedRaw.addAll(activeData['requests'] as List<dynamic>);
      }
      if (matchedData['success'] == true && matchedData['matchedRequests'] is List) {
        anySuccess = true;
        combinedRaw.addAll(matchedData['matchedRequests'] as List<dynamic>);
      }

      if (!mounted) return;
      if (anySuccess) {
        final Map<String, Map<String, dynamic>> dedupedMap = {};
        for (final r in combinedRaw) {
          if (r is! Map) continue;
          final rMap = Map<String, dynamic>.from(r);
          final id = (rMap['_id'] ?? rMap['id'] ?? '').toString();
          if (id.isEmpty) continue;
          dedupedMap[id] = {...?dedupedMap[id], ...rMap};
        }

        final updated = <Map<String, dynamic>>[];
        for (final entry in dedupedMap.entries) {
          final norm = normalizeBloodRequestMap(entry.value, currentUserId, auth.userLat, auth.userLon);
          final targetDonorId = (norm['targetDonorId'] ?? '').toString();
          final isTargetedToMe = norm['isTargetedToMe'] == true;
          final isAcceptedByMe = norm['isAcceptedByMe'] == true;

          if (!isTargetedToMe && !isAcceptedByMe && targetDonorId.isNotEmpty) {
            continue;
          }
          if (norm['requesterId'] == currentUserId) {
            continue;
          }
          updated.add(norm);
        }

        updated.sort((a, b) => (a['distance'] as double).compareTo(b['distance'] as double));

        setState(() {
          requestsList = updated;
          isLoading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => isLoading = false);
    }
  }

  Future<void> _submitPatientDecision(String reqId, {required bool received, String reason = ''}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final pathSegment = received ? 'patient-confirm' : 'patient-not-received';
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/donations/$reqId/$pathSegment'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({
          'decision': received ? 'confirmed' : 'not_received',
          if (reason.trim().isNotEmpty) 'reason': reason.trim(),
        }),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text((data['message'] ?? (res.statusCode == 200 ? 'Updated!' : 'Unable to save response')).toString()),
          backgroundColor: res.statusCode == 200 && data['success'] == true
              ? (received ? const Color(0xFF10B981) : const Color(0xFFF59E0B))
              : const Color(0xFFDC2626),
        ),
      );
      if (res.statusCode == 200 && data['success'] == true) {
        fetchRequests();
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Network error saving confirmation.'), backgroundColor: Color(0xFFDC2626)),
      );
    }
  }

  Future<void> _donorRespond(String reqId, String action, Map<String, dynamic> req) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    final userRole = auth.role;
    final targetDonorId = (req['targetDonorId'] ?? '').toString();
    final requesterId = (req['requesterId'] ?? '').toString();

    // 1. Client-Side Authorization: Role Check
    if (!auth.isDonor) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Forbidden: Only registered donors can accept or reject blood requests.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    // 2. Client-Side Authorization: Requester Check (cannot respond to own request)
    if (currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Forbidden: Requesters cannot respond to their own blood requests.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    // 3. Client-Side Authorization: Target Donor Validation (targeted requests belong only to targetDonor)
    if (currentUserId.isEmpty || (targetDonorId.isNotEmpty && targetDonorId != currentUserId)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Forbidden: Only the assigned target donor can respond to this request.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    try {
      final bool hasTarget = targetDonorId.isNotEmpty;
      final Uri uri = (!hasTarget && action == 'accept')
          ? Uri.parse('${auth.apiBaseUrl}/requests/$reqId/accept')
          : Uri.parse('${auth.apiBaseUrl}/requests/$reqId/donor-respond');
      final res = await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}'
        },
        body: (!hasTarget && action == 'accept') ? null : jsonEncode({'action': action}),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() {
          req['status'] = action == 'accept' ? 'Accepted' : 'Rejected';
          if (action == 'accept') {
            req['isAcceptedByMe'] = true;
            req['acceptedDonorId'] = currentUserId;
          }
        });
        if (action == 'accept') {
          auth.addPoints(100);
          fetchRequests();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('🎉 Request Accepted! Patient has been notified. (+100 Savior Points)'),
              backgroundColor: Color(0xFF10B981),
            ),
          );
          if (mounted) {
            await auth.startLiveLocationSharing(context);
          }
        } else {
          fetchRequests();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Request Rejected. Patient notified.'),
              backgroundColor: Color(0xFFDC2626),
            ),
          );
        }
      } else {
        final errorMsg = data['message'] ?? 'Unable to process request.';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errorMsg.toString()),
            backgroundColor: const Color(0xFFDC2626),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Network error responding to request. Please check connection.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    final bool isDonor = auth.isDonor;

    if (!isDonor) {
      return Scaffold(
        appBar: AppBar(title: const Text('📋 My Blood Requests')),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24.0),
            child: Text(
              'Nearby Blood Requests are available only for Donor accounts.\nUse My Blood Requests to track requests you submitted.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 14),
            ),
          ),
        ),
      );
    }

    final filtered = requestsList.where((r) {
      if (selectedBloodGroup != 'All' && r['bloodGroup'] != selectedBloodGroup) return false;
      if (selectedUrgency != 'All' && r['urgency'] != selectedUrgency) return false;
      if (selectedStatus != 'All' && r['status'] != selectedStatus) return false;
      final bool bypassRadius = r['isTargetedToMe'] == true || r['isAcceptedByMe'] == true;
      if (!bypassRadius && (r['distance'] as double) > maxDistanceKm) return false;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('🚨 Nearby Blood Requests'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: fetchRequests,
          )
        ],
      ),
      body: Column(
        children: [
          // GPS Location Status Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            color: const Color(0xFF10B981).withOpacity(0.12),
            child: Row(
              children: [
                const Icon(Icons.gps_fixed, color: Color(0xFF10B981), size: 18),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'GPS Fix: ${auth.userLat.toStringAsFixed(4)}° N, ${auth.userLon.toStringAsFixed(4)}° E (${auth.userAddress})',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF10B981)),
                  ),
                ),
              ],
            ),
          ),

          // Filters Card
          Container(
            color: const Color(0xFF1E293B),
            padding: const EdgeInsets.all(12),
            child: Column(
              children: [
                Row(
                  children: [
                    Text(
                      'Search Radius: ${maxDistanceKm.toInt()} km',
                      style: const TextStyle(fontSize: 12, color: Colors.grey, fontWeight: FontWeight.bold),
                    ),
                    Expanded(
                      child: Slider(
                        value: maxDistanceKm,
                        min: 1.0,
                        max: 50.0,
                        activeColor: const Color(0xFFFF3E3E),
                        onChanged: (val) => setState(() => maxDistanceKm = val),
                      ),
                    ),
                  ],
                ),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      // Blood Group Dropdown
                      DropdownButton<String>(
                        value: selectedBloodGroup,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        items: ['All', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                            .map((bg) => DropdownMenuItem(value: bg, child: Text('Blood: $bg')))
                            .toList(),
                        onChanged: (val) => setState(() => selectedBloodGroup = val!),
                      ),
                      const SizedBox(width: 12),

                      // Urgency Dropdown
                      DropdownButton<String>(
                        value: selectedUrgency,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        items: ['All', 'Critical', 'High', 'Normal']
                            .map((u) => DropdownMenuItem(value: u, child: Text('Urgency: $u')))
                            .toList(),
                        onChanged: (val) => setState(() => selectedUrgency = val!),
                      ),
                      const SizedBox(width: 12),

                      // Status Dropdown
                      DropdownButton<String>(
                        value: selectedStatus,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        items: ['All', 'Pending', 'Accepted', 'Rejected', 'Completed']
                            .map((s) => DropdownMenuItem(value: s, child: Text('Status: $s')))
                            .toList(),
                        onChanged: (val) => setState(() => selectedStatus = val!),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          if ((donorEligibility ?? auth.user?['eligibility'])?['isCooldownComplete'] == false)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              child: buildDonorEligibilitySummaryCard(
                eligibility: donorEligibility ??
                    (auth.user?['eligibility'] is Map
                        ? Map<String, dynamic>.from(auth.user!['eligibility'] as Map)
                        : null),
                compact: true,
              ),
            ),

          // Requests List / Empty State
          Expanded(
            child: isLoading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFFFF3E3E)))
                : filtered.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24.0),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.location_off_outlined, size: 48, color: Colors.grey),
                              const SizedBox(height: 12),
                              Text(
                                'No blood requests found within ${maxDistanceKm.toInt()} km.',
                                textAlign: TextAlign.center,
                                style: const TextStyle(color: Colors.grey, fontSize: 14),
                              ),
                              const SizedBox(height: 16),
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFFFF3E3E),
                                  foregroundColor: Colors.white,
                                ),
                                onPressed: () => setState(() => maxDistanceKm = (maxDistanceKm + 15.0).clamp(1.0, 50.0)),
                                icon: const Icon(Icons.zoom_out_map),
                                label: const Text('Expand Search Radius (+15 km)'),
                              )
                            ],
                          ),
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: filtered.length,
                        itemBuilder: (context, index) {
                          final req = filtered[index];
                          final isCritical = req['urgency'] == 'Critical' || req['urgency'] == 'Emergency';
                          final String reqStatus = req['status'] ?? 'Pending';
                          final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
                          final String targetDonorId = (req['targetDonorId'] ?? '').toString();
                          final String requesterId = (req['requesterId'] ?? '').toString();
                          final bool isTargetDonor = currentUserId.isNotEmpty && targetDonorId.isNotEmpty && targetDonorId == currentUserId;
                          final bool isAssignedToOther = targetDonorId.isNotEmpty && targetDonorId != currentUserId;
                          final bool isRequester = currentUserId.isNotEmpty && requesterId.isNotEmpty && requesterId == currentUserId;
                          final effEligibility = donorEligibility ??
                              (auth.user?['eligibility'] is Map
                                  ? Map<String, dynamic>.from(auth.user!['eligibility'] as Map)
                                  : null);
                          final bool isCooldownActive = effEligibility?['isCooldownComplete'] == false;
                          final bool isDonorAvailable = auth.user?['isAvailable'] != false;
                          final bool isDonorEligible = !isCooldownActive &&
                              ((req['donorEligibleToMatch'] == true) ||
                                  (effEligibility?['isEligible'] != false && isDonorAvailable));
                          final bool canRespondBroadcast = isTargetDonor || (targetDonorId.isEmpty && isDonorEligible);
                          final bool canDonorRespond = isDonor && reqStatus == 'Pending' && !isRequester && isDonorAvailable && isDonorEligible && canRespondBroadcast;

                          return Card(
                            color: isCritical ? const Color(0xFF2C1010) : const Color(0xFF121620),
                            margin: const EdgeInsets.only(bottom: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                              side: BorderSide(
                                color: isCritical ? Colors.redAccent.withOpacity(0.5) : Colors.white10,
                              ),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.all(16.0),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Row(
                                        children: [
                                          CircleAvatar(
                                            backgroundColor: isCritical ? Colors.red : Colors.orange,
                                            child: Text(
                                              req['bloodGroup'],
                                              style: const TextStyle(fontWeight: FontWeight.bold, color: Colors.white),
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                isDonor 
                                                    ? (isTargetDonor ? 'Blood Request Assigned to You: ${req['patientName']}' : 'Patient: ${req['patientName']}')
                                                    : 'Patient: ${req['patientName']}',
                                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Colors.white),
                                              ),
                                              Text(
                                                '${req['unitsRequired']} Units Required • ${req['requestedTime']}',
                                                style: const TextStyle(fontSize: 11, color: Colors.grey),
                                              ),
                                            ],
                                          )
                                        ],
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: isCritical ? Colors.red.withOpacity(0.3) : Colors.orange.withOpacity(0.3),
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          '🚨 ${req['urgency']}',
                                          style: TextStyle(
                                            color: isCritical ? Colors.redAccent : Colors.orangeAccent,
                                            fontWeight: FontWeight.bold,
                                            fontSize: 11,
                                          ),
                                        ),
                                      )
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  Text('🏥 Hospital: ${req['hospitalName']}', style: const TextStyle(fontSize: 13, color: Colors.white70)),
                                  Text('📍 Location: ${req['distance']} km away (${req['locationName']})', style: const TextStyle(fontSize: 12, color: Colors.greenAccent)),
                                  if ((req['notes'] as String).isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(top: 4.0),
                                      child: Text('📝 Notes: ${req['notes']}', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                                    ),
                                  const SizedBox(height: 14),

                                  // Status Banner
                                  Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: reqStatus == 'Accepted'
                                          ? const Color(0xFF10B981).withOpacity(0.15)
                                          : reqStatus == 'Rejected'
                                              ? const Color(0xFFDC2626).withOpacity(0.15)
                                              : Colors.orange.withOpacity(0.15),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Row(
                                      children: [
                                        Icon(
                                          (reqStatus == 'Accepted' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                              ? Icons.check_circle
                                              : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                  ? Icons.cancel
                                                  : Icons.hourglass_top,
                                          color: (reqStatus == 'Accepted' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                              ? const Color(0xFF10B981)
                                              : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                  ? const Color(0xFFDC2626)
                                                  : Colors.orangeAccent,
                                          size: 18,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            (reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                                ? 'Status: Patient Confirmed${formatConfirmDateTime(req['confirmedAt']).isNotEmpty ? ' • ${formatConfirmDateTime(req['confirmedAt'])}' : ''}'
                                                : reqStatus == 'Not Received'
                                                    ? 'Status: Not Received by Patient'
                                                    : reqStatus == 'Accepted'
                                                        ? (isDonor && isTargetDonor
                                                            ? 'Status: Accepted • Pending Patient Confirmation'
                                                            : (isRequester
                                                                ? 'Donor Accepted (${req['acceptedDonorName']}) • Pending Your Confirmation'
                                                                : 'Status: Accepted • Pending Patient Confirmation'))
                                                        : reqStatus == 'Rejected'
                                                            ? 'Status: Rejected by Donor'
                                                            : (isAssignedToOther
                                                                ? 'Status: Assigned to Selected Donor'
                                                                : (isRequester
                                                                    ? 'Status: Pending (Request Sent to Selected Donor)'
                                                                    : (isTargetDonor
                                                                        ? 'Status: Pending (Request Assigned to You)'
                                                                        : 'Status: Pending (Emergency Broadcast)'))),
                                            style: TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 12,
                                              color: (reqStatus == 'Accepted' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                                  ? const Color(0xFF10B981)
                                                  : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                      ? const Color(0xFFDC2626)
                                                      : Colors.orangeAccent,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 12),

                                  // Action Buttons: ONLY the authorized target donor gets ACCEPT and REJECT!
                                  if (canDonorRespond) ...[
                                    Row(
                                      children: [
                                        Expanded(
                                          child: ElevatedButton.icon(
                                            style: ElevatedButton.styleFrom(
                                              backgroundColor: const Color(0xFF10B981),
                                              foregroundColor: Colors.white,
                                              padding: const EdgeInsets.symmetric(vertical: 10),
                                            ),
                                            onPressed: () => _donorRespond(req['id'], 'accept', req),
                                            icon: const Icon(Icons.check, size: 16),
                                            label: const Text('ACCEPT', style: TextStyle(fontWeight: FontWeight.bold)),
                                          ),
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: OutlinedButton.icon(
                                            style: OutlinedButton.styleFrom(
                                              foregroundColor: const Color(0xFFDC2626),
                                              side: const BorderSide(color: Color(0xFFDC2626)),
                                              padding: const EdgeInsets.symmetric(vertical: 10),
                                            ),
                                            onPressed: () => _donorRespond(req['id'], 'reject', req),
                                            icon: const Icon(Icons.close, size: 16),
                                            label: const Text('REJECT', style: TextStyle(fontWeight: FontWeight.bold)),
                                          ),
                                        ),
                                      ],
                                    )
                                  ] else ...[
                                    Builder(builder: (context) {
                                      final cv = req['completionVerification'] is Map
                                          ? Map<String, dynamic>.from(req['completionVerification'])
                                          : <String, dynamic>{};
                                      final bool donorConfirmed = cv['donorConfirmed'] == true;
                                      final bool requesterConfirmed = cv['requesterConfirmed'] == true;
                                      final bool canChat = (reqStatus == 'Accepted' || reqStatus == 'Collected') &&
                                          ((isDonor && !isRequester && (req['requesterId'] ?? '').toString().isNotEmpty) ||
                                           (isRequester && (req['acceptedDonorId'] ?? '').toString().isNotEmpty));

                                      return Column(
                                        crossAxisAlignment: CrossAxisAlignment.stretch,
                                        children: [
                                          Row(
                                            children: [
                                              Expanded(
                                                child: OutlinedButton.icon(
                                                  style: OutlinedButton.styleFrom(
                                                    foregroundColor: Colors.white70,
                                                    side: const BorderSide(color: Colors.white24),
                                                  ),
                                                  onPressed: () => showBloodRequestPreviewModal(
                                                    context,
                                                    req,
                                                    onAcceptHelp: canDonorRespond
                                                        ? () => _donorRespond(req['id'].toString(), 'accept', req)
                                                        : null,
                                                  ),
                                                  icon: const Icon(Icons.info_outline, size: 16),
                                                  label: Text(
                                                    isAssignedToOther
                                                        ? 'Assigned to Selected Donor • View Details'
                                                        : 'View Details / Location'
                                                  ),
                                                ),
                                              ),
                                              if (canChat) ...[
                                                const SizedBox(width: 8),
                                                ElevatedButton.icon(
                                                  style: ElevatedButton.styleFrom(
                                                    backgroundColor: const Color(0xFF8B5CF6),
                                                    foregroundColor: Colors.white,
                                                  ),
                                                  onPressed: () {
                                                    final peerId = isDonor
                                                        ? (req['requesterId'] ?? '').toString()
                                                        : (req['acceptedDonorId'] ?? '').toString();
                                                    final peerName = isDonor
                                                        ? (req['requesterName'] ?? 'Requester').toString()
                                                        : (req['acceptedDonorName'] ?? 'Assigned Donor').toString();
                                                    openRequestChatModal(context, peerId, peerName, req['bloodGroup'].toString());
                                                  },
                                                  icon: const Icon(Icons.chat_bubble_outline, size: 15),
                                                  label: const Text('Chat'),
                                                ),
                                              ],
                                              if (isDonor &&
                                                  !isRequester &&
                                                  (req['isAcceptedByMe'] == true ||
                                                      (currentUserId.isNotEmpty &&
                                                          (req['acceptedDonorId'] ?? '').toString() == currentUserId)) &&
                                                  (reqStatus == 'Accepted' || reqStatus == 'Collected')) ...[
                                                const SizedBox(width: 6),
                                                OutlinedButton.icon(
                                                  style: OutlinedButton.styleFrom(
                                                    foregroundColor: const Color(0xFF00D2FF),
                                                    side: const BorderSide(color: Color(0xFF00D2FF)),
                                                  ),
                                                  onPressed: () {
                                                    showModalBottomSheet(
                                                      context: context,
                                                      backgroundColor: const Color(0xFF121620),
                                                      isScrollControlled: true,
                                                      shape: const RoundedRectangleBorder(
                                                        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                                                      ),
                                                      builder: (_) => _TrackDonorLiveSheet(requestSummary: req),
                                                    );
                                                  },
                                                  icon: const Icon(Icons.map_outlined, size: 15),
                                                  label: const Text('Map'),
                                                ),
                                              ],
                                            ],
                                          ),
                                          if (isDonor &&
                                              !isRequester &&
                                              (req['isAcceptedByMe'] == true ||
                                                  (currentUserId.isNotEmpty &&
                                                      (req['acceptedDonorId'] ?? '').toString() == currentUserId)) &&
                                              (reqStatus == 'Accepted' || reqStatus == 'Collected')) ...[
                                            const SizedBox(height: 8),
                                            Builder(
                                              builder: (ctx) {
                                                final bool sharingOn = auth.isSharingLiveLocation || auth.user?['locationConsent'] == true;
                                                return Column(
                                                  crossAxisAlignment: CrossAxisAlignment.stretch,
                                                  children: [
                                                    ElevatedButton.icon(
                                                      style: ElevatedButton.styleFrom(
                                                        backgroundColor: sharingOn ? const Color(0xFFDC2626) : const Color(0xFF10B981),
                                                        foregroundColor: Colors.white,
                                                      ),
                                                      onPressed: sharingOn
                                                          ? () => auth.stopLiveLocationSharing()
                                                          : () => auth.startLiveLocationSharing(ctx),
                                                      icon: Icon(sharingOn ? Icons.location_off : Icons.my_location, size: 16),
                                                      label: Text(
                                                        sharingOn ? 'Stop Sharing' : 'Start Sharing',
                                                        style: const TextStyle(fontWeight: FontWeight.bold),
                                                      ),
                                                    ),
                                                    if (sharingOn)
                                                      Padding(
                                                        padding: const EdgeInsets.only(top: 4.0),
                                                        child: Text(
                                                          '📍 Sharing live GPS (${auth.userLat.toStringAsFixed(4)}, ${auth.userLon.toStringAsFixed(4)})',
                                                          style: const TextStyle(color: Colors.greenAccent, fontSize: 11),
                                                        ),
                                                      ),
                                                    if (auth.locationPermissionError.isNotEmpty)
                                                      Padding(
                                                        padding: const EdgeInsets.only(top: 4.0),
                                                        child: Text(
                                                          '⚠️ ${auth.locationPermissionError}',
                                                          style: const TextStyle(color: Colors.orangeAccent, fontSize: 11),
                                                        ),
                                                      ),
                                                  ],
                                                );
                                              },
                                            ),
                                          ],
                                          if (isDonor &&
                                              !isRequester &&
                                              (reqStatus == 'Accepted' || reqStatus == 'Collected') &&
                                              (cv['patientConfirmationStatus'] ?? '') != 'Patient Confirmed' &&
                                              (cv['patientConfirmationStatus'] ?? '') != 'Not Received') ...[
                                            const SizedBox(height: 8),
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFF59E0B).withOpacity(0.12),
                                                borderRadius: BorderRadius.circular(8),
                                                border: Border.all(color: const Color(0xFFF59E0B).withOpacity(0.35)),
                                              ),
                                              child: const Text(
                                                '⏳ Pending Patient Confirmation — Check your registered email for confirmation OTP to share with the patient after donating.',
                                                style: TextStyle(color: Color(0xFFFDE68A), fontSize: 11, fontWeight: FontWeight.w600),
                                              ),
                                            ),
                                          ],
                                        ],
                                      );
                                    })
                                  ]
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

// 7B. Request Blood User Screen: My Blood Requests ONLY (zero nearby requests, zero accept/reject actions)
class MyBloodRequestsTab extends StatefulWidget {
  const MyBloodRequestsTab({super.key});

  @override
  State<MyBloodRequestsTab> createState() => _MyBloodRequestsTabState();
}

class _MyBloodRequestsTabState extends State<MyBloodRequestsTab> {
  String selectedBloodGroup = 'All';
  String selectedStatus = 'All';
  List<Map<String, dynamic>> myRequests = [];
  bool isLoading = true;
  Timer? _refreshTimer;
  IO.Socket? _socketRef;

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.isUser && auth.token.isNotEmpty) {
      fetchMyRequests();
      _refreshTimer = Timer.periodic(const Duration(seconds: 8), (_) => fetchMyRequests());
      _socketRef = auth.socket;
      if (_socketRef != null) {
        _socketRef!.on('request_status_update', _onRealtimeUpdate);
        _socketRef!.on('patient_confirmation_updated', _onRealtimeUpdate);
        _socketRef!.on('confirmation_otp_sent', _onRealtimeUpdate);
        _socketRef!.on('donation_confirmed', _onRealtimeUpdate);
        _socketRef!.on('donor_accepted_notification', _onRealtimeUpdate);
      }
    } else {
      isLoading = false;
    }
  }

  final Map<String, TextEditingController> _otpControllers = {};
  final Map<String, String> _selectedOtpDonorIds = {};
  final Map<String, String> _otpStatusErrors = {};
  final Map<String, Map<String, dynamic>> _otpSessionHints = {};
  final Set<String> _otpBusyRequestIds = {};

  TextEditingController _otpCtrlFor(String reqId) {
    return _otpControllers.putIfAbsent(reqId, () => TextEditingController());
  }

  void _onRealtimeUpdate(dynamic _) {
    if (!mounted) return;
    fetchMyRequests();
  }

  @override
  void dispose() {
    for (final c in _otpControllers.values) {
      c.dispose();
    }
    _refreshTimer?.cancel();
    _socketRef?.off('request_status_update', _onRealtimeUpdate);
    _socketRef?.off('patient_confirmation_updated', _onRealtimeUpdate);
    _socketRef?.off('confirmation_otp_sent', _onRealtimeUpdate);
    _socketRef?.off('donation_confirmed', _onRealtimeUpdate);
    _socketRef?.off('donor_accepted_notification', _onRealtimeUpdate);
    super.dispose();
  }

  Future<void> fetchMyRequests() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (!auth.isUser || auth.token.isEmpty) {
      if (mounted) setState(() => isLoading = false);
      return;
    }
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/requests/active'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      );
      if (!mounted) return;
      final data = jsonDecode(res.body);
      if (data['success'] == true && data['requests'] is List) {
        final updated = <Map<String, dynamic>>[];
        for (final raw in (data['requests'] as List<dynamic>)) {
          if (raw is! Map) continue;
          final norm = normalizeBloodRequestMap(
            Map<String, dynamic>.from(raw),
            currentUserId,
            auth.userLat,
            auth.userLon,
          );
          if (currentUserId.isNotEmpty && norm['requesterId'] != currentUserId) {
            continue;
          }
          updated.add(norm);
        }
        setState(() {
          myRequests = updated;
          isLoading = false;
        });
      } else {
        setState(() => isLoading = false);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => isLoading = false);
    }
  }

  Future<void> _confirmBloodReceived(String reqId, {String donorId = '', String donorName = '', String hospitalName = ''}) async {
    if (reqId.isEmpty || !mounted) return;
    final auth = Provider.of<AuthProvider>(context, listen: false);
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => _PatientOtpConfirmationDialog(
        apiBaseUrl: auth.apiBaseUrl,
        token: auth.token,
        requestId: reqId,
        donorId: donorId,
        donorName: donorName,
        hospitalName: hospitalName,
        onOtpSent: (meta) {
          if (!mounted) return;
          setState(() {
            _otpSessionHints[reqId] = {
              'active': true,
              'maskedEmail': (meta['maskedEmail'] ?? '').toString(),
              'expiresAt': (meta['expiresAt'] ?? '').toString(),
              'remainingAttempts': meta['remainingAttempts'] ?? 3,
              'selectedDonorId': (meta['selectedDonorId'] ?? donorId).toString(),
            };
          });
          fetchMyRequests();
        },
        onConfirmed: (msg) {
          if (!mounted) return;
          setState(() {
            _otpSessionHints.remove(reqId);
            _otpStatusErrors.remove(reqId);
            _otpCtrlFor(reqId).clear();
          });
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(msg), backgroundColor: const Color(0xFF10B981)),
          );
          fetchMyRequests();
        },
      ),
    );
  }

  Future<void> _sendConfirmationOtp(String reqId, {String donorId = ''}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (reqId.isEmpty || auth.token.isEmpty) return;
    setState(() {
      _otpBusyRequestIds.add(reqId);
      _otpStatusErrors.remove(reqId);
    });
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/donations/$reqId/send-confirmation-otp'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({
          if (donorId.isNotEmpty) 'donorId': donorId,
        }),
      );
      final data = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() {
          _otpSessionHints[reqId] = {
            'active': true,
            'maskedEmail': (data['maskedEmail'] ?? '').toString(),
            'expiresAt': (data['expiresAt'] ?? '').toString(),
            'remainingAttempts': data['remainingAttempts'] ?? 3,
            'selectedDonorId': (data['selectedDonorId'] ?? donorId).toString(),
          };
          _otpCtrlFor(reqId).clear();
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((data['message'] ?? 'OTP sent to donor\'s registered email.').toString()),
            backgroundColor: const Color(0xFF10B981),
          ),
        );
        fetchMyRequests();
      } else {
        final errMsg = (data['message'] ?? 'Unable to send OTP to donor email.').toString();
        setState(() => _otpStatusErrors[reqId] = errMsg);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errMsg), backgroundColor: const Color(0xFFDC2626)),
        );
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _otpStatusErrors[reqId] = 'Network error sending OTP.');
    } finally {
      if (mounted) setState(() => _otpBusyRequestIds.remove(reqId));
    }
  }

  Future<void> _verifyOtpAndConfirm(String reqId, {String donorId = ''}) async {
    final otp = _otpCtrlFor(reqId).text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(otp)) {
      setState(() => _otpStatusErrors[reqId] = 'Please enter the 6-digit numeric OTP from the donor.');
      return;
    }
    final auth = Provider.of<AuthProvider>(context, listen: false);
    setState(() {
      _otpBusyRequestIds.add(reqId);
      _otpStatusErrors.remove(reqId);
    });
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/donations/$reqId/patient-confirm'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({
          'otp': otp,
          if (donorId.isNotEmpty) 'donorId': donorId,
        }),
      );
      final data = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() {
          _otpSessionHints.remove(reqId);
          _otpStatusErrors.remove(reqId);
          _otpCtrlFor(reqId).clear();
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((data['message'] ?? 'Donation status updated to Patient Confirmed!').toString()),
            backgroundColor: const Color(0xFF10B981),
          ),
        );
        fetchMyRequests();
      } else {
        final errMsg = (data['message'] ?? 'Invalid or expired OTP.').toString();
        setState(() {
          _otpStatusErrors[reqId] = errMsg;
          if (data['remainingAttempts'] != null && _otpSessionHints[reqId] != null) {
            _otpSessionHints[reqId]!['remainingAttempts'] = data['remainingAttempts'];
          }
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(errMsg), backgroundColor: const Color(0xFFDC2626)),
        );
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _otpStatusErrors[reqId] = 'Network error verifying OTP.');
    } finally {
      if (mounted) setState(() => _otpBusyRequestIds.remove(reqId));
    }
  }

  Future<void> _reportNotReceived(String reqId, {String donorName = ''}) async {
    final reasonCtrl = TextEditingController();
    final String? reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1E2430),
        title: const Text('Report Blood Not Received', style: TextStyle(color: Colors.white)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Mark that blood was not received from ${donorName.isNotEmpty ? donorName : 'the donor'}? This donation will NOT be counted as completed.',
              style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: reasonCtrl,
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'Reason (optional)',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(null), child: const Text('Cancel', style: TextStyle(color: Colors.grey))),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFDC2626), foregroundColor: Colors.white),
            onPressed: () => Navigator.of(ctx).pop(reasonCtrl.text.trim()),
            child: const Text('Mark Not Received'),
          ),
        ],
      ),
    );
    reasonCtrl.dispose();
    if (reason == null || !mounted) return;
    await _submitPatientConfirmation(reqId, received: false, reason: reason);
  }

  Future<void> _submitPatientConfirmation(String reqId, {required bool received, String reason = ''}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final endpoint = received ? 'patient-confirm' : 'patient-not-received';
    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/donations/$reqId/$endpoint'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({
          'decision': received ? 'confirmed' : 'not_received',
          if (reason.trim().isNotEmpty) 'reason': reason.trim(),
        }),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text((data['message'] ?? (res.statusCode == 200 ? 'Confirmation updated!' : 'Unable to confirm')).toString()),
          backgroundColor: res.statusCode == 200 && data['success'] == true
              ? (received ? const Color(0xFF10B981) : const Color(0xFFF59E0B))
              : const Color(0xFFDC2626),
        ),
      );
      if (res.statusCode == 200 && data['success'] == true) {
        fetchMyRequests();
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Network error saving confirmation.'), backgroundColor: Color(0xFFDC2626)),
      );
    }
  }

  Future<void> _cancelBloodRequest(String reqId) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (reqId.isEmpty || auth.token.isEmpty) return;
    try {
      final res = await http.put(
        Uri.parse('${auth.apiBaseUrl}/requests/$reqId/status'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({'status': 'Cancelled', 'reason': 'Cancelled by requester'}),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text((data['message'] ?? (res.statusCode == 200 ? 'Blood request cancelled.' : 'Unable to cancel request.')).toString()),
          backgroundColor: res.statusCode == 200 && data['success'] == true ? const Color(0xFF10B981) : const Color(0xFFDC2626),
        ),
      );
      if (res.statusCode == 200 && data['success'] == true) {
        fetchMyRequests();
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Network error cancelling request.'), backgroundColor: Color(0xFFDC2626)),
      );
    }
  }

  Future<void> _showDonorTrackingModal(Map<String, dynamic> req) async {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF121620),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (_) => _TrackDonorLiveSheet(requestSummary: req),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    if (!auth.isUser) {
      return Scaffold(
        appBar: AppBar(title: const Text('📋 My Blood Requests')),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24.0),
            child: Text(
              'My Blood Requests is available only for Request Blood User accounts.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 14),
            ),
          ),
        ),
      );
    }

    final filtered = myRequests.where((r) {
      if (selectedBloodGroup != 'All' && r['bloodGroup'] != selectedBloodGroup) return false;
      if (selectedStatus != 'All' && r['status'] != selectedStatus) return false;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('📋 My Blood Requests'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: fetchMyRequests,
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: const Color(0xFF1E293B),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                DropdownButton<String>(
                  value: selectedBloodGroup,
                  dropdownColor: const Color(0xFF1E293B),
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  items: ['All', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                      .map((bg) => DropdownMenuItem(value: bg, child: Text('Blood: $bg')))
                      .toList(),
                  onChanged: (val) => setState(() => selectedBloodGroup = val!),
                ),
                DropdownButton<String>(
                  value: selectedStatus,
                  dropdownColor: const Color(0xFF1E293B),
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  items: ['All', 'Pending', 'Accepted', 'Collected', 'Patient Confirmed', 'Not Received', 'Completed', 'Rejected']
                      .map((s) => DropdownMenuItem(value: s, child: Text('Status: $s')))
                      .toList(),
                  onChanged: (val) => setState(() => selectedStatus = val!),
                ),
              ],
            ),
          ),
          Expanded(
            child: isLoading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFFFF3E3E)))
                : filtered.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24.0),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.bloodtype_outlined, size: 48, color: Colors.grey),
                              const SizedBox(height: 12),
                              const Text(
                                'You have not created any blood requests yet.',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: Colors.grey, fontSize: 14),
                              ),
                              const SizedBox(height: 16),
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFFFF3E3E),
                                  foregroundColor: Colors.white,
                                ),
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(builder: (_) => const BloodRequestFormScreen()),
                                  );
                                },
                                icon: const Icon(Icons.add_alert),
                                label: const Text('Create Blood Request'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: filtered.length,
                        itemBuilder: (context, index) {
                          final req = filtered[index];
                          final bool isCritical = req['urgency'] == 'Critical' || req['urgency'] == 'Emergency';
                          final String reqStatus = (req['status'] ?? 'Pending').toString();
                          final String acceptedDonorId = (req['acceptedDonorId'] ?? '').toString();
                          final String acceptedDonorName = (req['acceptedDonorName'] ?? '').toString();
                          final String acceptedDonorBlood = (req['acceptedDonorBloodGroup'] ?? '').toString();
                          final cv = req['completionVerification'] is Map
                              ? Map<String, dynamic>.from(req['completionVerification'])
                              : <String, dynamic>{};
                          final String patientConfirmState = (cv['patientConfirmationStatus'] ?? '').toString();
                          final bool isPatientConfirmed = reqStatus == 'Patient Confirmed' ||
                              reqStatus == 'Completed' ||
                              patientConfirmState == 'Patient Confirmed';
                          final bool isNotReceived =
                              reqStatus == 'Not Received' || patientConfirmState == 'Not Received';
                          final bool canChat = (reqStatus == 'Accepted' || reqStatus == 'Collected') && acceptedDonorId.isNotEmpty;

                          return Card(
                            color: isCritical ? const Color(0xFF2C1010) : const Color(0xFF121620),
                            margin: const EdgeInsets.only(bottom: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                              side: BorderSide(
                                color: isCritical ? Colors.redAccent.withOpacity(0.5) : Colors.white10,
                              ),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.all(16.0),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Row(
                                        children: [
                                          CircleAvatar(
                                            backgroundColor: isCritical ? Colors.red : Colors.orange,
                                            child: Text(
                                              req['bloodGroup'],
                                              style: const TextStyle(fontWeight: FontWeight.bold, color: Colors.white),
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                'Patient: ${req['patientName']}',
                                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Colors.white),
                                              ),
                                              Text(
                                                '${req['unitsRequired']} Units • ${req['requestedTime']}',
                                                style: const TextStyle(fontSize: 11, color: Colors.grey),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          if (req['isSOS'] == true) ...[
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFFF3E3E),
                                                borderRadius: BorderRadius.circular(4),
                                              ),
                                              child: const Text(
                                                'EMERGENCY SOS',
                                                style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 10),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                          ],
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                            decoration: BoxDecoration(
                                              color: isCritical ? Colors.red.withOpacity(0.3) : Colors.orange.withOpacity(0.3),
                                              borderRadius: BorderRadius.circular(4),
                                            ),
                                            child: Text(
                                              '${req['urgency']}',
                                              style: TextStyle(
                                                color: isCritical ? Colors.redAccent : Colors.orangeAccent,
                                                fontWeight: FontWeight.bold,
                                                fontSize: 11,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 10),
                                  Text('🏥 Hospital: ${req['hospitalName']}', style: const TextStyle(fontSize: 13, color: Colors.white70)),
                                  Text('📍 Address: ${req['locationName']}', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                                  if (acceptedDonorName.isNotEmpty) ...[
                                    const SizedBox(height: 6),
                                    Text(
                                      '🤝 Assigned Donor: $acceptedDonorName${acceptedDonorBlood.isNotEmpty ? ' ($acceptedDonorBlood)' : ''}',
                                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF10B981)),
                                    ),
                                  ],
                                  const SizedBox(height: 12),
                                  Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: (reqStatus == 'Accepted' || reqStatus == 'Collected' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                          ? const Color(0xFF10B981).withOpacity(0.15)
                                          : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                              ? const Color(0xFFDC2626).withOpacity(0.15)
                                              : Colors.orange.withOpacity(0.15),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Row(
                                      children: [
                                        Icon(
                                          (reqStatus == 'Accepted' || reqStatus == 'Collected' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                              ? Icons.check_circle
                                              : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                  ? Icons.cancel
                                                  : Icons.hourglass_top,
                                          color: (reqStatus == 'Accepted' || reqStatus == 'Collected' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                              ? const Color(0xFF10B981)
                                              : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                  ? const Color(0xFFDC2626)
                                                  : Colors.orangeAccent,
                                          size: 18,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            (reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                                ? 'Status: Patient Confirmed${formatConfirmDateTime(cv['requesterConfirmedAt'] ?? req['confirmedAt']).isNotEmpty ? ' • Confirmed at ${formatConfirmDateTime(cv['requesterConfirmedAt'] ?? req['confirmedAt'])}' : ''}'
                                                : reqStatus == 'Not Received'
                                                    ? 'Status: Not Received${formatConfirmDateTime(cv['notReceivedAt']).isNotEmpty ? ' • Marked at ${formatConfirmDateTime(cv['notReceivedAt'])}' : ''}'
                                                    : (reqStatus == 'Accepted' || reqStatus == 'Collected')
                                                        ? 'Status: $reqStatus • Donor Assigned ($acceptedDonorName) • Pending Patient Confirmation'
                                                        : reqStatus == 'Rejected'
                                                            ? 'Status: Rejected by Selected Donor'
                                                            : 'Status: Pending (Searching Compatible Donors)',
                                            style: TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 12,
                                              color: (reqStatus == 'Accepted' || reqStatus == 'Collected' || reqStatus == 'Patient Confirmed' || reqStatus == 'Completed')
                                                  ? const Color(0xFF10B981)
                                                  : (reqStatus == 'Rejected' || reqStatus == 'Not Received')
                                                      ? const Color(0xFFDC2626)
                                                      : Colors.orangeAccent,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      OutlinedButton.icon(
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: Colors.white70,
                                          side: const BorderSide(color: Colors.white24),
                                        ),
                                        onPressed: () => showBloodRequestPreviewModal(
                                          context,
                                          req,
                                          onCancelRequest: reqStatus == 'Pending'
                                              ? () => _cancelBloodRequest(req['id'].toString())
                                              : null,
                                          onTrackRequest: () => _showDonorTrackingModal(req),
                                          onConfirmBloodReceived: (reqStatus == 'Accepted' || reqStatus == 'Collected') &&
                                                  !isPatientConfirmed &&
                                                  !isNotReceived &&
                                                  acceptedDonorId.isNotEmpty
                                              ? () => _confirmBloodReceived(
                                                    req['id'].toString(),
                                                    donorId: acceptedDonorId,
                                                    donorName: acceptedDonorName,
                                                    hospitalName: (req['hospitalName'] ?? '').toString(),
                                                  )
                                              : null,
                                          onReportNotReceived: (reqStatus == 'Accepted' || reqStatus == 'Collected') &&
                                                  !isPatientConfirmed &&
                                                  !isNotReceived &&
                                                  acceptedDonorId.isNotEmpty
                                              ? () => _reportNotReceived(
                                                    req['id'].toString(),
                                                    donorName: acceptedDonorName,
                                                  )
                                              : null,
                                        ),
                                        icon: const Icon(Icons.info_outline, size: 16),
                                        label: const Text('View Details'),
                                      ),
                                      OutlinedButton.icon(
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: const Color(0xFF00D2FF),
                                          side: const BorderSide(color: Color(0xFF00D2FF)),
                                        ),
                                        onPressed: () => _showDonorTrackingModal(req),
                                        icon: const Icon(Icons.location_searching, size: 16),
                                        label: Text(canChat ? 'Track Donor' : 'Track Request'),
                                      ),
                                      if (reqStatus == 'Pending')
                                        OutlinedButton.icon(
                                          style: OutlinedButton.styleFrom(
                                            foregroundColor: const Color(0xFFFF3E3E),
                                            side: const BorderSide(color: Color(0xFFFF3E3E)),
                                          ),
                                          onPressed: () => _cancelBloodRequest(req['id'].toString()),
                                          icon: const Icon(Icons.cancel_outlined, size: 16),
                                          label: const Text('Cancel Request'),
                                        ),
                                      if (canChat) ...[
                                        ElevatedButton.icon(
                                          style: ElevatedButton.styleFrom(
                                            backgroundColor: const Color(0xFF8B5CF6),
                                            foregroundColor: Colors.white,
                                          ),
                                          onPressed: () => openRequestChatModal(
                                            context,
                                            acceptedDonorId,
                                            acceptedDonorName.isNotEmpty ? acceptedDonorName : 'Assigned Donor',
                                            acceptedDonorBlood.isNotEmpty ? acceptedDonorBlood : req['bloodGroup'].toString(),
                                          ),
                                          icon: const Icon(Icons.chat_bubble_outline, size: 15),
                                          label: const Text('Chat'),
                                        ),
                                        OutlinedButton.icon(
                                          style: OutlinedButton.styleFrom(
                                            foregroundColor: Colors.greenAccent,
                                            side: const BorderSide(color: Colors.greenAccent),
                                          ),
                                          onPressed: () => launchMapsDirections(
                                            req['lat'] is num ? (req['lat'] as num).toDouble() : 17.4399,
                                            req['lon'] is num ? (req['lon'] as num).toDouble() : 78.4983,
                                            address: (req['locationName'] ?? req['hospitalName'])?.toString(),
                                          ),
                                          icon: const Icon(Icons.directions, size: 16),
                                          label: const Text('Directions'),
                                        ),
                                      ],
                                    ],
                                  ),
                                  if ((reqStatus == 'Accepted' || reqStatus == 'Collected') &&
                                      !isPatientConfirmed &&
                                      !isNotReceived &&
                                      acceptedDonorId.isNotEmpty) ...[
                                    const SizedBox(height: 10),
                                    Builder(builder: (_) {
                                      final reqIdStr = req['id'].toString();
                                      final donorsList = (req['acceptedDonorsList'] is List && (req['acceptedDonorsList'] as List).isNotEmpty)
                                          ? (req['acceptedDonorsList'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
                                          : <Map<String, dynamic>>[
                                              {
                                                'id': acceptedDonorId,
                                                'name': acceptedDonorName.isNotEmpty ? acceptedDonorName : 'Assigned Donor',
                                                'bloodGroup': acceptedDonorBlood,
                                                'status': reqStatus,
                                              }
                                            ];
                                      final chosenDonorId = (_selectedOtpDonorIds[reqIdStr] != null &&
                                              donorsList.any((d) => d['id'] == _selectedOtpDonorIds[reqIdStr]))
                                          ? _selectedOtpDonorIds[reqIdStr]!
                                          : donorsList.first['id'].toString();
                                      final chosenDonor = donorsList.firstWhere(
                                        (d) => d['id'] == chosenDonorId,
                                        orElse: () => donorsList.first,
                                      );
                                      final localHint = _otpSessionHints[reqIdStr];
                                      final serverExpiresRaw = cv['otpExpiresAt']?.toString() ?? localHint?['expiresAt']?.toString() ?? '';
                                      final serverExpiresAt = DateTime.tryParse(serverExpiresRaw);
                                      final serverOtpUsed = cv['otpUsed'] == true;
                                      final serverOtpAttempts = (cv['otpAttempts'] is num) ? (cv['otpAttempts'] as num).toInt() : 0;
                                      final serverMaxAttempts = (cv['otpMaxAttempts'] is num) ? (cv['otpMaxAttempts'] as num).toInt() : 3;
                                      final hasServerActiveOtp = !serverOtpUsed &&
                                          serverExpiresAt != null &&
                                          serverExpiresAt.isAfter(DateTime.now()) &&
                                          (cv['otpSentToEmailMasked']?.toString().isNotEmpty == true);
                                      final bool isOtpBoxOpen = (localHint?['active'] == true) || hasServerActiveOtp;
                                      final maskedEmail = (localHint?['maskedEmail'] ?? cv['otpSentToEmailMasked'] ?? '').toString();
                                      final int remainingAttempts = localHint?['remainingAttempts'] is int
                                          ? localHint!['remainingAttempts'] as int
                                          : (serverMaxAttempts - serverOtpAttempts).clamp(0, serverMaxAttempts);
                                      final isBusy = _otpBusyRequestIds.contains(reqIdStr);
                                      final otpError = _otpStatusErrors[reqIdStr];

                                      return Container(
                                        padding: const EdgeInsets.all(12),
                                        decoration: BoxDecoration(
                                          color: const Color(0xFF0F172A),
                                          borderRadius: BorderRadius.circular(10),
                                          border: Border.all(color: const Color(0xFF10B981).withOpacity(0.35)),
                                        ),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            const Text(
                                              'Accepted Donor(s) Linked to This Request:',
                                              style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11, fontWeight: FontWeight.w600),
                                            ),
                                            const SizedBox(height: 6),
                                            Wrap(
                                              spacing: 6,
                                              runSpacing: 6,
                                              children: [
                                                for (final d in donorsList)
                                                  ChoiceChip(
                                                    selected: d['id'].toString() == chosenDonorId,
                                                    selectedColor: const Color(0xFF10B981).withOpacity(0.25),
                                                    backgroundColor: const Color(0xFF1E293B),
                                                    label: Text(
                                                      '${d['name']} (${d['bloodGroup']})',
                                                      style: TextStyle(
                                                        fontSize: 11.5,
                                                        color: d['id'].toString() == chosenDonorId ? const Color(0xFF34D399) : Colors.white70,
                                                        fontWeight: FontWeight.w600,
                                                      ),
                                                    ),
                                                    onSelected: (_) {
                                                      setState(() => _selectedOtpDonorIds[reqIdStr] = d['id'].toString());
                                                    },
                                                  ),
                                              ],
                                            ),
                                            const SizedBox(height: 10),
                                            Row(
                                              children: [
                                                Expanded(
                                                  child: ElevatedButton.icon(
                                                    style: ElevatedButton.styleFrom(
                                                      backgroundColor: const Color(0xFF10B981),
                                                      foregroundColor: Colors.white,
                                                    ),
                                                    onPressed: isBusy
                                                        ? null
                                                        : () => _confirmBloodReceived(
                                                              reqIdStr,
                                                              donorId: chosenDonorId,
                                                              donorName: (chosenDonor['name'] ?? '').toString(),
                                                              hospitalName: (req['hospitalName'] ?? '').toString(),
                                                            ),
                                                    icon: isBusy
                                                        ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                                        : const Icon(Icons.verified, size: 16),
                                                    label: Text(
                                                      isOtpBoxOpen ? 'RESEND OTP' : 'CONFIRM BLOOD RECEIVED',
                                                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold),
                                                    ),
                                                  ),
                                                ),
                                                const SizedBox(width: 8),
                                                Expanded(
                                                  child: OutlinedButton.icon(
                                                    style: OutlinedButton.styleFrom(
                                                      foregroundColor: const Color(0xFFEF4444),
                                                      side: const BorderSide(color: Color(0xFFEF4444)),
                                                    ),
                                                    onPressed: isBusy
                                                        ? null
                                                        : () => _reportNotReceived(
                                                              reqIdStr,
                                                              donorName: (chosenDonor['name'] ?? '').toString(),
                                                            ),
                                                    icon: const Icon(Icons.cancel_outlined, size: 16),
                                                    label: const Text('NOT RECEIVED', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                                                  ),
                                                ),
                                              ],
                                            ),
                                            if (isOtpBoxOpen) ...[
                                              const SizedBox(height: 10),
                                              Text(
                                                'OTP sent to ${chosenDonor['name']}\'s email ($maskedEmail) • Expires in 5 minutes • $remainingAttempts attempts left',
                                                style: const TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.w600),
                                              ),
                                              const SizedBox(height: 8),
                                              Row(
                                                children: [
                                                  Expanded(
                                                    child: TextField(
                                                      controller: _otpCtrlFor(reqIdStr),
                                                      keyboardType: TextInputType.number,
                                                      maxLength: 6,
                                                      style: const TextStyle(color: Colors.white, letterSpacing: 4, fontWeight: FontWeight.bold),
                                                      decoration: const InputDecoration(
                                                        counterText: '',
                                                        hintText: 'Enter 6-digit OTP',
                                                        hintStyle: TextStyle(color: Colors.grey, letterSpacing: 0),
                                                        border: OutlineInputBorder(),
                                                        contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                                      ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  ElevatedButton(
                                                    style: ElevatedButton.styleFrom(
                                                      backgroundColor: const Color(0xFF00D2FF),
                                                      foregroundColor: Colors.black,
                                                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                                                    ),
                                                    onPressed: isBusy
                                                        ? null
                                                        : () => _verifyOtpAndConfirm(reqIdStr, donorId: chosenDonorId),
                                                    child: const Text('VERIFY OTP', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                                                  ),
                                                ],
                                              ),
                                            ],
                                            if (otpError != null && otpError.isNotEmpty) ...[
                                              const SizedBox(height: 6),
                                              Text(otpError, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5)),
                                            ],
                                          ],
                                        ),
                                      );
                                    }),
                                  ],
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

class _PatientOtpConfirmationDialog extends StatefulWidget {
  final String apiBaseUrl;
  final String token;
  final String requestId;
  final String donorId;
  final String donorName;
  final String hospitalName;
  final void Function(Map<String, dynamic> meta) onOtpSent;
  final void Function(String message) onConfirmed;

  const _PatientOtpConfirmationDialog({
    required this.apiBaseUrl,
    required this.token,
    required this.requestId,
    required this.donorId,
    required this.donorName,
    required this.hospitalName,
    required this.onOtpSent,
    required this.onConfirmed,
  });

  @override
  State<_PatientOtpConfirmationDialog> createState() => _PatientOtpConfirmationDialogState();
}

class _PatientOtpConfirmationDialogState extends State<_PatientOtpConfirmationDialog> {
  final TextEditingController _otpController = TextEditingController();
  bool _isSendingOtp = false;
  bool _isVerifying = false;
  bool _otpSent = false;
  String _maskedEmail = '';
  int _remainingAttempts = 3;
  String? _statusMessage;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _sendOtp();
    });
  }

  @override
  void dispose() {
    _otpController.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    if (_isSendingOtp || _isVerifying) return;
    setState(() {
      _isSendingOtp = true;
      _errorMessage = null;
      _statusMessage = 'Sending 6-digit OTP to ${widget.donorName.isNotEmpty ? widget.donorName : 'donor'}\'s registered email...';
    });
    try {
      final res = await http.post(
        Uri.parse('${widget.apiBaseUrl}/donations/${widget.requestId}/send-confirmation-otp'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${widget.token}',
        },
        body: jsonEncode({
          if (widget.donorId.isNotEmpty) 'donorId': widget.donorId,
        }),
      );
      final data = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() {
          _otpSent = true;
          _maskedEmail = (data['maskedEmail'] ?? '').toString();
          _remainingAttempts = (data['remainingAttempts'] is num) ? (data['remainingAttempts'] as num).toInt() : 3;
          _statusMessage = (data['message'] ?? 'Confirmation OTP sent to donor\'s email. Valid for 5 minutes.').toString();
          _otpController.clear();
        });
        widget.onOtpSent(Map<String, dynamic>.from(data as Map));
      } else {
        setState(() {
          _statusMessage = null;
          _errorMessage = (data['message'] ?? 'Unable to send OTP to donor email.').toString();
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _statusMessage = null;
        _errorMessage = 'Network error sending OTP. Please check your connection.';
      });
    } finally {
      if (mounted) setState(() => _isSendingOtp = false);
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otpController.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(otp)) {
      setState(() => _errorMessage = 'Please enter the 6-digit OTP received from the donor.');
      return;
    }
    setState(() {
      _isVerifying = true;
      _errorMessage = null;
    });
    try {
      final res = await http.post(
        Uri.parse('${widget.apiBaseUrl}/donations/${widget.requestId}/patient-confirm'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${widget.token}',
        },
        body: jsonEncode({
          'otp': otp,
          if (widget.donorId.isNotEmpty) 'donorId': widget.donorId,
        }),
      );
      final data = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true) {
        final msg = (data['message'] ?? 'Donation status updated to Patient Confirmed!').toString();
        Navigator.of(context).pop();
        widget.onConfirmed(msg);
      } else {
        setState(() {
          if (data['remainingAttempts'] is num) {
            _remainingAttempts = (data['remainingAttempts'] as num).toInt();
          }
          _errorMessage = (data['message'] ?? 'Invalid or expired OTP.').toString();
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _errorMessage = 'Network error verifying OTP. Please retry.');
    } finally {
      if (mounted) setState(() => _isVerifying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final donorLabel = widget.donorName.isNotEmpty ? widget.donorName : 'Assigned Donor';
    return AlertDialog(
      backgroundColor: const Color(0xFF121620),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFF10B981), width: 1.2),
      ),
      title: const Row(
        children: [
          Icon(Icons.verified_user_outlined, color: Color(0xFF10B981)),
          SizedBox(width: 8),
          Expanded(
            child: Text(
              'Confirm Blood Received (OTP)',
              style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
            ),
          ),
        ],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Donor: $donorLabel${widget.hospitalName.isNotEmpty ? '\nHospital: ${widget.hospitalName}' : ''}',
              style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 13, height: 1.4),
            ),
            const SizedBox(height: 12),
            if (_isSendingOtp)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  children: [
                    SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981))),
                    SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Sending 6-digit OTP to donor email...',
                        style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12.5),
                      ),
                    ),
                  ],
                ),
              ),
            if (_statusMessage != null && !_isSendingOtp)
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFF10B981).withOpacity(0.14),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFF10B981).withOpacity(0.45)),
                ),
                child: Text(
                  _statusMessage!,
                  style: const TextStyle(color: Color(0xFF34D399), fontSize: 12, height: 1.35),
                ),
              ),
            const SizedBox(height: 12),
            if (_otpSent) ...[
              Text(
                'Ask $donorLabel for the 6-digit OTP sent to $_maskedEmail (5 min validity • $_remainingAttempts attempts left).',
                style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _otpController,
                keyboardType: TextInputType.number,
                maxLength: 6,
                enabled: !_isVerifying && !_isSendingOtp,
                style: const TextStyle(color: Colors.white, letterSpacing: 6, fontSize: 18, fontWeight: FontWeight.bold),
                decoration: const InputDecoration(
                  counterText: '',
                  labelText: 'Enter 6-digit OTP',
                  hintText: '000000',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
            if (_errorMessage != null) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFDC2626).withOpacity(0.15),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFEF4444).withOpacity(0.5)),
                ),
                child: Text(_errorMessage!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: (_isSendingOtp || _isVerifying) ? null : () => Navigator.of(context).pop(),
          child: const Text('Close', style: TextStyle(color: Colors.grey)),
        ),
        TextButton(
          onPressed: (_isSendingOtp || _isVerifying) ? null : _sendOtp,
          child: Text(_otpSent ? 'Resend OTP' : 'Retry Send OTP', style: const TextStyle(color: Color(0xFF00D2FF))),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: const Color(0xFF10B981),
            foregroundColor: Colors.white,
          ),
          onPressed: (!_otpSent || _isSendingOtp || _isVerifying) ? null : _verifyOtp,
          child: _isVerifying
              ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Text('Verify OTP', style: TextStyle(fontWeight: FontWeight.bold)),
        ),
      ],
    );
  }
}

enum _LiveMarkerKind { hospital, requester, donor }

class _LiveMapMarker {
  final String keyId;
  final _LiveMarkerKind kind;
  final double lat;
  final double lon;
  final String label;

  const _LiveMapMarker({
    required this.keyId,
    required this.kind,
    required this.lat,
    required this.lon,
    required this.label,
  });
}

Map<String, Offset> _projectGeoMarkers(
  List<_LiveMapMarker> markers,
  Size size, {
  double zoomLevel = 1.0,
}) {
  final Map<String, Offset> projected = {};
  if (markers.isEmpty) return projected;

  double minLat = markers.first.lat;
  double maxLat = markers.first.lat;
  double minLon = markers.first.lon;
  double maxLon = markers.first.lon;

  for (final m in markers) {
    if (m.lat < minLat) minLat = m.lat;
    if (m.lat > maxLat) maxLat = m.lat;
    if (m.lon < minLon) minLon = m.lon;
    if (m.lon > maxLon) maxLon = m.lon;
  }

  final double midLat = (minLat + maxLat) / 2;
  final double midLon = (minLon + maxLon) / 2;
  final double spanLat = (maxLat - minLat).abs().clamp(0.012, 4.0);
  final double spanLon = (maxLon - minLon).abs().clamp(0.012, 4.0);

  final double scaleX = ((size.width * 0.62) / spanLon) * zoomLevel;
  final double scaleY = ((size.height * 0.56) / spanLat) * zoomLevel;
  final double scale = math.min(scaleX, scaleY);
  final Offset center = Offset(size.width / 2, size.height / 2);

  for (final m in markers) {
    final double rawX = center.dx + (m.lon - midLon) * scale;
    final double rawY = center.dy - (m.lat - midLat) * scale;
    Offset candidate = Offset(
      rawX.clamp(22.0, math.max(22.0, size.width - 70.0)),
      rawY.clamp(20.0, math.max(20.0, size.height - 20.0)),
    );
    // Keep overlapping pins visually distinguishable without altering real stored coordinates
    for (final existing in projected.values) {
      if ((existing - candidate).distance < 16.0) {
        candidate = Offset(
          (candidate.dx + 18.0).clamp(22.0, math.max(22.0, size.width - 70.0)),
          (candidate.dy - 14.0).clamp(20.0, math.max(20.0, size.height - 20.0)),
        );
      }
    }
    projected[m.keyId] = candidate;
  }
  return projected;
}

void _drawLiveMarkerPin(
  Canvas canvas,
  Offset pos,
  _LiveMapMarker marker, {
  double pulse = 0.0,
}) {
  if (marker.kind == _LiveMarkerKind.hospital) {
    canvas.drawCircle(pos, 14, Paint()..color = const Color(0xFFFF3E3E).withOpacity(0.25));
    final rect = RRect.fromRectAndRadius(
      Rect.fromCenter(center: pos, width: 18, height: 18),
      const Radius.circular(4),
    );
    canvas.drawRRect(rect, Paint()..color = const Color(0xFFFF3E3E));
    final crossPaint = Paint()
      ..color = Colors.white
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(Offset(pos.dx - 4.5, pos.dy), Offset(pos.dx + 4.5, pos.dy), crossPaint);
    canvas.drawLine(Offset(pos.dx, pos.dy - 4.5), Offset(pos.dx, pos.dy + 4.5), crossPaint);

    final tp = TextPainter(
      text: TextSpan(text: marker.label, style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold)),
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: 130);
    tp.paint(canvas, Offset(pos.dx + 12, pos.dy - 6));
  } else if (marker.kind == _LiveMarkerKind.requester) {
    canvas.drawCircle(pos, 12 + pulse * 4, Paint()..color = const Color(0xFF00D2FF).withOpacity(0.22));
    canvas.drawCircle(pos, 8, Paint()..color = const Color(0xFF0284C7));
    canvas.drawCircle(pos, 8, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 1.5);
    final iconTp = TextPainter(
      text: const TextSpan(text: 'R', style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold)),
      textDirection: TextDirection.ltr,
    )..layout();
    iconTp.paint(canvas, Offset(pos.dx - iconTp.width / 2, pos.dy - iconTp.height / 2));

    final tp = TextPainter(
      text: TextSpan(text: marker.label, style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 10, fontWeight: FontWeight.bold)),
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: 130);
    tp.paint(canvas, Offset(pos.dx + 11, pos.dy - 6));
  } else {
    canvas.drawCircle(pos, 12 + pulse * 5, Paint()..color = const Color(0xFF10B981).withOpacity(0.28));
    canvas.drawCircle(pos, 8, Paint()..color = const Color(0xFF10B981));
    canvas.drawCircle(pos, 8, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 1.5);
    final iconTp = TextPainter(
      text: const TextSpan(text: 'D', style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold)),
      textDirection: TextDirection.ltr,
    )..layout();
    iconTp.paint(canvas, Offset(pos.dx - iconTp.width / 2, pos.dy - iconTp.height / 2));

    final tp = TextPainter(
      text: TextSpan(text: marker.label, style: const TextStyle(color: Colors.greenAccent, fontSize: 10, fontWeight: FontWeight.bold)),
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: 130);
    tp.paint(canvas, Offset(pos.dx + 11, pos.dy - 6));
  }
}

class _TrackDonorLiveSheet extends StatefulWidget {
  final Map<String, dynamic> requestSummary;
  const _TrackDonorLiveSheet({required this.requestSummary});

  @override
  State<_TrackDonorLiveSheet> createState() => _TrackDonorLiveSheetState();
}

class _TrackDonorLiveSheetState extends State<_TrackDonorLiveSheet> {
  Map<String, dynamic>? tracking;
  bool isLoading = true;
  bool isRefreshingRequesterGps = false;
  String errorText = '';
  Timer? _pollTimer;
  IO.Socket? _socketRef;

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final reqId = (widget.requestSummary['id'] ?? '').toString();
    _fetchTracking();
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (_) => _fetchTracking());

    if (auth.socket == null && auth.token.isNotEmpty) {
      auth.initSocket();
    }
    _socketRef = auth.socket;
    if (_socketRef != null && reqId.isNotEmpty) {
      _socketRef!.emit('join_request_room', {'requestId': reqId});
      _socketRef!.on('assigned_donor_location_update', _onSocketDonorLocation);
      _socketRef!.on('requester_location_updated', _onSocketRequesterLocation);
      _socketRef!.on('donor_location_sharing_stopped', _onSocketStopped);
    }
  }

  void _onSocketDonorLocation(dynamic data) {
    if (!mounted || data is! Map) return;
    final reqId = (widget.requestSummary['id'] ?? '').toString();
    if (data['requestId'] != null && data['requestId'].toString() != reqId) return;

    final String incomingDonorId = (data['donorId'] ?? data['userId'] ?? '').toString();
    final String expectedDonorId = (tracking?['assignedDonor'] is Map
            ? tracking!['assignedDonor']['id']
            : widget.requestSummary['acceptedDonorId'])
        ?.toString() ??
        '';
    if (expectedDonorId.isNotEmpty && incomingDonorId.isNotEmpty && incomingDonorId != expectedDonorId) {
      return;
    }

    final coords = data['coordinates'];
    if (coords is List && coords.length >= 2 && tracking != null) {
      final lonVal = (coords[0] as num).toDouble();
      final latVal = (coords[1] as num).toDouble();
      if (latVal != 0.0 || lonVal != 0.0) {
        setState(() {
          final updatedTracking = Map<String, dynamic>.from(tracking!);
          final donorMap = updatedTracking['assignedDonor'] is Map
              ? Map<String, dynamic>.from(updatedTracking['assignedDonor'] as Map)
              : <String, dynamic>{
                  'id': incomingDonorId,
                  'name': (data['name'] ?? 'Assigned Donor').toString(),
                  'bloodGroup': (data['bloodGroup'] ?? widget.requestSummary['bloodGroup'] ?? 'O+').toString(),
                };
          donorMap['locationConsent'] = true;
          donorMap['coordinates'] = [lonVal, latVal];
          donorMap['locationUpdatedAt'] = (data['locationUpdatedAt'] ?? DateTime.now().toIso8601String()).toString();
          updatedTracking['assignedDonor'] = donorMap;
          updatedTracking['trackingStatus'] = 'Active';

          final hospCoords = updatedTracking['hospital'] is Map ? (updatedTracking['hospital'] as Map)['coordinates'] : null;
          if (hospCoords is List && hospCoords.length >= 2) {
            final dKm = calculateHaversineDistance(
              latVal,
              lonVal,
              (hospCoords[1] as num).toDouble(),
              (hospCoords[0] as num).toDouble(),
            );
            updatedTracking['distanceKm'] = double.parse(dKm.toStringAsFixed(1));
          }
          final reqCoords = updatedTracking['requesterLocation'] is List
              ? updatedTracking['requesterLocation'] as List
              : (updatedTracking['requester'] is Map ? (updatedTracking['requester'] as Map)['coordinates'] : null);
          if (reqCoords is List && reqCoords.length >= 2) {
            final dReqKm = calculateHaversineDistance(
              latVal,
              lonVal,
              (reqCoords[1] as num).toDouble(),
              (reqCoords[0] as num).toDouble(),
            );
            updatedTracking['donorToRequesterDistanceKm'] = double.parse(dReqKm.toStringAsFixed(1));
          }
          tracking = updatedTracking;
        });
      }
    }
    _fetchTracking();
  }

  void _onSocketRequesterLocation(dynamic data) {
    if (!mounted || data is! Map) return;
    final reqId = (widget.requestSummary['id'] ?? '').toString();
    if (data['requestId'] != null && data['requestId'].toString() != reqId) return;

    final String incomingReqUserId = (data['requesterId'] ?? '').toString();
    final String expectedReqUserId = (tracking?['requester'] is Map
            ? tracking!['requester']['id']
            : widget.requestSummary['requesterId'])
        ?.toString() ??
        '';
    if (expectedReqUserId.isNotEmpty && incomingReqUserId.isNotEmpty && incomingReqUserId != expectedReqUserId) {
      return;
    }

    final coords = data['coordinates'];
    if (tracking != null && coords is List && coords.length >= 2) {
      final lonVal = (coords[0] as num).toDouble();
      final latVal = (coords[1] as num).toDouble();
      if (latVal != 0.0 || lonVal != 0.0) {
        setState(() {
          final updatedTracking = Map<String, dynamic>.from(tracking!);
          final reqMap = updatedTracking['requester'] is Map
              ? Map<String, dynamic>.from(updatedTracking['requester'] as Map)
              : <String, dynamic>{
                  'id': incomingReqUserId,
                  'name': (data['name'] ?? widget.requestSummary['requesterName'] ?? 'Requester').toString(),
                };
          reqMap['locationConsent'] = data['locationConsent'] != false;
          reqMap['coordinates'] = [lonVal, latVal];
          reqMap['locationUpdatedAt'] = (data['locationUpdatedAt'] ?? DateTime.now().toIso8601String()).toString();
          updatedTracking['requester'] = reqMap;
          updatedTracking['requesterLocation'] = [lonVal, latVal];
          updatedTracking['requesterLocationConsent'] = data['locationConsent'] != false;
          updatedTracking['requesterLocationUpdatedAt'] = reqMap['locationUpdatedAt'];
          tracking = updatedTracking;
        });
      }
    }
    _fetchTracking();
  }

  void _onSocketStopped(dynamic data) {
    if (!mounted) return;
    final reqId = (widget.requestSummary['id'] ?? '').toString();
    if (data is Map && data['requestId'] != null && data['requestId'].toString() != reqId) return;
    if (tracking != null) {
      setState(() {
        final updatedTracking = Map<String, dynamic>.from(tracking!);
        if (updatedTracking['assignedDonor'] is Map) {
          final donorMap = Map<String, dynamic>.from(updatedTracking['assignedDonor'] as Map);
          donorMap['locationConsent'] = false;
          donorMap['coordinates'] = null;
          updatedTracking['assignedDonor'] = donorMap;
        }
        updatedTracking['trackingStatus'] = (data is Map && data['reason'] != null) ? 'Request Inactive' : 'Sharing Stopped';
        tracking = updatedTracking;
      });
    }
    _fetchTracking();
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _socketRef?.off('assigned_donor_location_update', _onSocketDonorLocation);
    _socketRef?.off('requester_location_updated', _onSocketRequesterLocation);
    _socketRef?.off('donor_location_sharing_stopped', _onSocketStopped);
    super.dispose();
  }

  Future<void> _fetchTracking() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final reqId = (widget.requestSummary['id'] ?? '').toString();
    if (reqId.isEmpty || auth.token.isEmpty) {
      if (mounted) setState(() => isLoading = false);
      return;
    }
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/requests/$reqId/tracking'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      );
      if (!mounted) return;
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true && data['tracking'] is Map) {
        setState(() {
          tracking = Map<String, dynamic>.from(data['tracking'] as Map);
          isLoading = false;
          errorText = '';
        });
      } else {
        setState(() {
          isLoading = false;
          errorText = (data['message'] ?? 'Unable to load tracking info').toString();
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        isLoading = false;
        errorText = 'Network error loading live tracking.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    final req = widget.requestSummary;
    final hospital = tracking?['hospital'] is Map ? tracking!['hospital'] as Map : {};
    final donor = tracking?['assignedDonor'] is Map ? tracking!['assignedDonor'] as Map : null;
    final reqUser = tracking?['requester'] is Map ? tracking!['requester'] as Map : null;
    final String requesterId = (reqUser?['id'] ?? req['requesterId'] ?? '').toString();
    final String donorId = (donor?['id'] ?? req['acceptedDonorId'] ?? '').toString();
    final bool isRequesterViewer = !auth.isDonor || (currentUserId.isNotEmpty && currentUserId == requesterId);

    final String status = (tracking?['status'] ?? req['status'] ?? 'Pending').toString();
    final String trackingStatus = (tracking?['trackingStatus'] ?? 'Sharing Stopped').toString();
    final bool hasConsent = donor != null && donor['locationConsent'] == true && donor['coordinates'] is List;
    final List? donorCoords = hasConsent ? donor['coordinates'] as List : null;
    final List? hospCoords = hospital['coordinates'] is List ? hospital['coordinates'] as List : null;

    final List? reqCoords = (tracking?['requesterLocation'] is List)
        ? tracking!['requesterLocation'] as List
        : (reqUser?['coordinates'] is List ? reqUser!['coordinates'] as List : null);

    double? donorLat;
    double? donorLon;
    if (donorCoords != null && donorCoords.length >= 2) {
      final parsedLon = (donorCoords[0] as num).toDouble();
      final parsedLat = (donorCoords[1] as num).toDouble();
      if (parsedLat != 0.0 || parsedLon != 0.0) {
        donorLat = parsedLat;
        donorLon = parsedLon;
      }
    }

    double? requesterLat;
    double? requesterLon;
    if (reqCoords != null && reqCoords.length >= 2) {
      final parsedLon = (reqCoords[0] as num).toDouble();
      final parsedLat = (reqCoords[1] as num).toDouble();
      if (parsedLat != 0.0 || parsedLon != 0.0) {
        requesterLat = parsedLat;
        requesterLon = parsedLon;
      }
    }

    double? hospLat = req['lat'] is num ? (req['lat'] as num).toDouble() : null;
    double? hospLon = req['lon'] is num ? (req['lon'] as num).toDouble() : null;
    if (hospCoords != null && hospCoords.length >= 2) {
      final lonVal = (hospCoords[0] as num).toDouble();
      final latVal = (hospCoords[1] as num).toDouble();
      if (latVal != 0.0 || lonVal != 0.0) {
        hospLat = latVal;
        hospLon = lonVal;
      }
    }

    double? distanceKm = tracking?['distanceKm'] is num ? (tracking!['distanceKm'] as num).toDouble() : null;
    if (distanceKm == null && donorLat != null && donorLon != null && hospLat != null && hospLon != null) {
      distanceKm = calculateHaversineDistance(donorLat, donorLon, hospLat, hospLon);
    }
    double? donorToReqKm = tracking?['donorToRequesterDistanceKm'] is num
        ? (tracking!['donorToRequesterDistanceKm'] as num).toDouble()
        : null;
    if (donorToReqKm == null && donorLat != null && donorLon != null && requesterLat != null && requesterLon != null) {
      donorToReqKm = calculateHaversineDistance(donorLat, donorLon, requesterLat, requesterLon);
    }
    final bool routingAvailable = tracking?['routingAvailable'] == true;
    final int? etaMins = (routingAvailable && tracking?['estimatedArrivalMinutes'] is num)
        ? (tracking!['estimatedArrivalMinutes'] as num).round()
        : null;
    final String donorUpdatedAt = (donor?['locationUpdatedAt'] ?? '').toString();
    final String reqUpdatedAt = (reqUser?['locationUpdatedAt'] ?? tracking?['requesterLocationUpdatedAt'] ?? '').toString();

    return Padding(
      padding: const EdgeInsets.all(20),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    '📍 Live Map & Tracking (${req['bloodGroup']})',
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: trackingStatus == 'Active' ? Colors.green.withOpacity(0.2) : Colors.orange.withOpacity(0.2),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    trackingStatus,
                    style: TextStyle(
                      color: trackingStatus == 'Active' ? Colors.greenAccent : Colors.orangeAccent,
                      fontWeight: FontWeight.bold,
                      fontSize: 11,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              '🏥 Destination: ${hospital['name'] ?? req['hospitalName']}${(hospital['address'] ?? req['locationName']).toString().isNotEmpty ? ' • ${hospital['address'] ?? req['locationName']}' : ''}',
              style: const TextStyle(color: Colors.white70, fontSize: 13),
            ),
            if (hospLat != null && hospLon != null)
              Text(
                'Hospital GPS: ${hospLat.toStringAsFixed(4)}, ${hospLon.toStringAsFixed(4)}',
                style: const TextStyle(color: Colors.grey, fontSize: 11),
              ),
            const SizedBox(height: 4),
            Text('Request Status: $status', style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 13)),
            if (errorText.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('⚠️ $errorText', style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
            ],
            const SizedBox(height: 12),
            if (isLoading)
              const SizedBox(
                height: 190,
                child: Center(child: CircularProgressIndicator(color: Color(0xFFFF3E3E))),
              )
            else ...[
              SizedBox(
                height: 200,
                width: double.infinity,
                child: LayoutBuilder(
                  builder: (context, constraints) => ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: InteractiveViewer(
                      minScale: 0.8,
                      maxScale: 3.0,
                      child: CustomPaint(
                        size: Size(constraints.maxWidth, 200),
                        painter: _TrackDonorMapPainter(
                          hospLat: hospLat,
                          hospLon: hospLon,
                          requesterId: requesterId,
                          requesterLat: requesterLat,
                          requesterLon: requesterLon,
                          requesterName: (reqUser?['name'] ?? req['requesterName'] ?? 'Requester').toString(),
                          donorId: donorId,
                          donorLat: donorLat,
                          donorLon: donorLon,
                          donorName: (donor?['name'] ?? 'Donor').toString(),
                          hospitalName: (hospital['name'] ?? req['hospitalName'] ?? 'Hospital').toString(),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              // Legend row for 3 separate markers
              Wrap(
                spacing: 12,
                runSpacing: 6,
                children: const [
                  Text('🏥 Hospital (Red +)', style: TextStyle(color: Colors.redAccent, fontSize: 11, fontWeight: FontWeight.w600)),
                  Text('🧑 Requester (Blue R)', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w600)),
                  Text('🩸 Donor (Green D)', style: TextStyle(color: Colors.greenAccent, fontSize: 11, fontWeight: FontWeight.w600)),
                ],
              ),
              const SizedBox(height: 10),
              // Requester independent live location section
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFF0F172A),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFF0284C7).withOpacity(0.4)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '🧑 Requester: ${(reqUser?['name'] ?? req['requesterName'] ?? 'Requester').toString()}',
                            style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold, fontSize: 12),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            requesterLat != null && requesterLon != null
                                ? 'Requester GPS: ${requesterLat.toStringAsFixed(4)}, ${requesterLon.toStringAsFixed(4)}'
                                : 'Requester GPS: Not shared yet',
                            style: const TextStyle(color: Colors.white70, fontSize: 11),
                          ),
                          if (reqUpdatedAt.isNotEmpty)
                            Text('Updated: ${formatRequestTimestamp(reqUpdatedAt)}', style: const TextStyle(color: Colors.grey, fontSize: 10)),
                        ],
                      ),
                    ),
                    if (isRequesterViewer)
                      TextButton.icon(
                        onPressed: isRefreshingRequesterGps
                            ? null
                            : () async {
                                setState(() => isRefreshingRequesterGps = true);
                                await auth.updateRequesterLiveLocation(context, requestId: (req['id'] ?? '').toString());
                                await _fetchTracking();
                                if (mounted) setState(() => isRefreshingRequesterGps = false);
                              },
                        icon: isRefreshingRequesterGps
                            ? const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2))
                            : const Icon(Icons.my_location, size: 15, color: Color(0xFF38BDF8)),
                        label: Text(
                          isRefreshingRequesterGps ? 'Updating...' : 'Refresh My GPS',
                          style: const TextStyle(fontSize: 11, color: Color(0xFF38BDF8)),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              // Donor independent live location section
              if (donor == null)
                const Text('No donor has accepted this request yet.', style: TextStyle(color: Colors.grey, fontSize: 13))
              else
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0F172A),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: (donorLat != null ? const Color(0xFF10B981) : Colors.orange).withOpacity(0.4),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '🩸 Assigned Donor: ${donor['name']} (${donor['bloodGroup'] ?? req['bloodGroup']})',
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12),
                      ),
                      const SizedBox(height: 3),
                      if (donorLat != null && donorLon != null) ...[
                        Text(
                          'Donor GPS: ${donorLat.toStringAsFixed(4)}, ${donorLon.toStringAsFixed(4)}'
                          '${distanceKm != null ? ' • Distance to Hospital: $distanceKm km' : ''}'
                          '${donorToReqKm != null ? ' • To Requester: $donorToReqKm km' : ''}'
                          '${etaMins != null ? ' • ETA: ~$etaMins mins' : ''}',
                          style: const TextStyle(color: Colors.greenAccent, fontSize: 11, fontWeight: FontWeight.w600),
                        ),
                        if (etaMins == null)
                          const Text(
                            'ETA will appear when road-routing data is available.',
                            style: TextStyle(color: Colors.grey, fontSize: 10),
                          ),
                        if (donorUpdatedAt.isNotEmpty)
                          Text('Updated: ${formatRequestTimestamp(donorUpdatedAt)}', style: const TextStyle(color: Colors.grey, fontSize: 10)),
                      ] else
                        Text(
                          status == 'Completed' || status == 'Cancelled'
                              ? 'Tracking ended because this request is $status.'
                              : 'Location sharing is currently disabled by the donor or GPS is unavailable.',
                          style: const TextStyle(color: Colors.orangeAccent, fontSize: 11),
                        ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E), foregroundColor: Colors.white),
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Close'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TrackDonorMapPainter extends CustomPainter {
  final double? hospLat;
  final double? hospLon;
  final String requesterId;
  final double? requesterLat;
  final double? requesterLon;
  final String requesterName;
  final String donorId;
  final double? donorLat;
  final double? donorLon;
  final String donorName;
  final String hospitalName;

  _TrackDonorMapPainter({
    required this.hospLat,
    required this.hospLon,
    this.requesterId = '',
    this.requesterLat,
    this.requesterLon,
    this.requesterName = 'Requester',
    this.donorId = '',
    required this.donorLat,
    required this.donorLon,
    required this.donorName,
    required this.hospitalName,
  });

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFF0A0C10));

    final gridPaint = Paint()..color = Colors.white.withOpacity(0.06)..strokeWidth = 1;
    for (double x = 0; x < size.width; x += 28) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), gridPaint);
    }
    for (double y = 0; y < size.height; y += 28) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    // Deduplicate user markers by unique ID and never confuse hospital/requester/donor
    final Map<String, _LiveMapMarker> markerMap = {};
    if (hospLat != null && hospLon != null && (hospLat != 0.0 || hospLon != 0.0)) {
      markerMap['hosp'] = _LiveMapMarker(
        keyId: 'hosp',
        kind: _LiveMarkerKind.hospital,
        lat: hospLat!,
        lon: hospLon!,
        label: hospitalName,
      );
    }
    if (requesterLat != null && requesterLon != null && (requesterLat != 0.0 || requesterLon != 0.0)) {
      final rKey = 'req:${requesterId.isNotEmpty ? requesterId : requesterName}';
      markerMap[rKey] = _LiveMapMarker(
        keyId: rKey,
        kind: _LiveMarkerKind.requester,
        lat: requesterLat!,
        lon: requesterLon!,
        label: '$requesterName (Requester)',
      );
    }
    if (donorLat != null && donorLon != null && (donorLat != 0.0 || donorLon != 0.0)) {
      final dKey = 'don:${donorId.isNotEmpty ? donorId : donorName}';
      markerMap[dKey] = _LiveMapMarker(
        keyId: dKey,
        kind: _LiveMarkerKind.donor,
        lat: donorLat!,
        lon: donorLon!,
        label: '$donorName (Donor)',
      );
    }

    final markers = markerMap.values.toList();
    if (markers.isEmpty) {
      final emptyTp = TextPainter(
        text: const TextSpan(text: 'Waiting for valid GPS coordinates...', style: TextStyle(color: Colors.grey, fontSize: 12)),
        textDirection: TextDirection.ltr,
      )..layout();
      emptyTp.paint(canvas, Offset((size.width - emptyTp.width) / 2, (size.height - emptyTp.height) / 2));
      return;
    }

    final projected = _projectGeoMarkers(markers, size);
    final Offset? hospPos = projected['hosp'];

    for (final m in markers) {
      final Offset? pos = projected[m.keyId];
      if (pos == null || hospPos == null) continue;
      if (m.kind == _LiveMarkerKind.donor) {
        canvas.drawLine(hospPos, pos, Paint()..color = const Color(0xFF10B981).withOpacity(0.75)..strokeWidth = 2.4);
      } else if (m.kind == _LiveMarkerKind.requester) {
        canvas.drawLine(hospPos, pos, Paint()..color = const Color(0xFF38BDF8).withOpacity(0.45)..strokeWidth = 1.6);
      }
    }

    for (final m in markers) {
      final Offset? pos = projected[m.keyId];
      if (pos != null) {
        _drawLiveMarkerPin(canvas, pos, m);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _TrackDonorMapPainter oldDelegate) =>
      oldDelegate.hospLat != hospLat ||
      oldDelegate.hospLon != hospLon ||
      oldDelegate.requesterLat != requesterLat ||
      oldDelegate.requesterLon != requesterLon ||
      oldDelegate.donorLat != donorLat ||
      oldDelegate.donorLon != donorLon;
}

// 8. Real-Time Google Maps Experience Screen (Spatial Map + Separate Requester/Donor/Hospital Markers)
class LiveMapTab extends StatefulWidget {
  const LiveMapTab({super.key});

  @override
  State<LiveMapTab> createState() => _LiveMapTabState();
}

class _LiveMapTabState extends State<LiveMapTab> with SingleTickerProviderStateMixin {
  late AnimationController _pulseController;
  double maxRadiusKm = 25.0;
  double zoomLevel = 1.0;

  String bloodGroupFilter = 'All';
  String urgencyFilter = 'All';
  String statusFilter = 'All';

  List<Map<String, dynamic>> realRequests = [];
  bool isLoading = false;
  Timer? _timer;
  IO.Socket? _socketRef;

  @override
  void initState() {
    super.initState();
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 3),
    )..repeat(reverse: true);

    fetchMapRequests();
    _timer = Timer.periodic(const Duration(seconds: 6), (_) => fetchMapRequests());

    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.socket == null && auth.token.isNotEmpty) {
      auth.initSocket();
    }
    _socketRef = auth.socket;
    if (_socketRef != null) {
      _socketRef!.on('assigned_donor_location_update', _onRealtimeLocationEvent);
      _socketRef!.on('requester_location_updated', _onRealtimeLocationEvent);
      _socketRef!.on('donor_location_sharing_stopped', _onRealtimeLocationEvent);
    }
  }

  void _onRealtimeLocationEvent(dynamic _) {
    if (!mounted) return;
    fetchMapRequests();
  }

  @override
  void dispose() {
    _pulseController.dispose();
    _timer?.cancel();
    _socketRef?.off('assigned_donor_location_update', _onRealtimeLocationEvent);
    _socketRef?.off('requester_location_updated', _onRealtimeLocationEvent);
    _socketRef?.off('donor_location_sharing_stopped', _onRealtimeLocationEvent);
    super.dispose();
  }

  Future<void> fetchMapRequests() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final String currentUserId = (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString();
    try {
      final res = await http.get(
        Uri.parse('${auth.apiBaseUrl}/requests/active'),
        headers: {'Authorization': 'Bearer ${auth.token}'},
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if (data['success'] == true && data['requests'] != null) {
        final List<dynamic> raw = data['requests'];
        final filteredRaw = !auth.isDonor
            ? raw.where((r) {
                final reqOwner = r['requester'] is Map ? (r['requester']['_id'] ?? r['requester']['id']) : r['requester'];
                return currentUserId.isEmpty || reqOwner?.toString() == currentUserId;
              }).toList()
            : raw;

        final Map<String, Map<String, dynamic>> deduped = {};
        for (final entry in filteredRaw) {
          if (entry is! Map) continue;
          final rMap = Map<String, dynamic>.from(entry);
          final id = (rMap['_id'] ?? rMap['id'] ?? '').toString();
          if (id.isEmpty) continue;
          final norm = normalizeBloodRequestMap(rMap, currentUserId, auth.userLat, auth.userLon);
          if (norm['lat'] == null || norm['lon'] == null) continue;
          deduped[id] = norm;
        }

        final updated = deduped.values.toList()
          ..sort((a, b) => (a['distance'] as double).compareTo(b['distance'] as double));

        setState(() {
          realRequests = updated;
          isLoading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);

    final filtered = realRequests.where((r) {
      if (bloodGroupFilter != 'All' && r['bloodGroup'] != bloodGroupFilter) return false;
      if (urgencyFilter != 'All' && r['urgency'] != urgencyFilter) return false;
      if (statusFilter != 'All' && r['status'] != statusFilter) return false;
      if ((r['distance'] as double) > maxRadiusKm) return false;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('🗺️ Real-Time Blood Map'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: fetchMapRequests,
          ),
          IconButton(
            icon: const Icon(Icons.my_location),
            onPressed: () async {
              if (auth.isDonor) {
                await auth.fetchRealGpsFix(context, saveToProfile: true);
              } else {
                await auth.updateRequesterLiveLocation(context);
              }
              fetchMapRequests();
            },
          )
        ],
      ),
      body: Column(
        children: [
          // Filter Controls Top Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            color: const Color(0xFF1E293B),
            child: Column(
              children: [
                Row(
                  children: [
                    Text('Search Radius: ${maxRadiusKm.toInt()} km', style: const TextStyle(fontSize: 12, color: Colors.grey, fontWeight: FontWeight.bold)),
                    Expanded(
                      child: Slider(
                        value: maxRadiusKm,
                        min: 1.0,
                        max: 50.0,
                        activeColor: const Color(0xFFFF3E3E),
                        onChanged: (val) => setState(() => maxRadiusKm = val),
                      ),
                    ),
                  ],
                ),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      DropdownButton<String>(
                        value: bloodGroupFilter,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 11),
                        items: ['All', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                            .map((bg) => DropdownMenuItem(value: bg, child: Text('Blood: $bg')))
                            .toList(),
                        onChanged: (val) => setState(() => bloodGroupFilter = val!),
                      ),
                      const SizedBox(width: 8),
                      DropdownButton<String>(
                        value: urgencyFilter,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 11),
                        items: ['All', 'Critical', 'High', 'Normal']
                            .map((u) => DropdownMenuItem(value: u, child: Text('Urgency: $u')))
                            .toList(),
                        onChanged: (val) => setState(() => urgencyFilter = val!),
                      ),
                      const SizedBox(width: 8),
                      DropdownButton<String>(
                        value: statusFilter,
                        dropdownColor: const Color(0xFF1E293B),
                        style: const TextStyle(color: Colors.white, fontSize: 11),
                        items: ['All', 'Pending', 'Accepted', 'Completed']
                            .map((s) => DropdownMenuItem(value: s, child: Text('Status: $s')))
                            .toList(),
                        onChanged: (val) => setState(() => statusFilter = val!),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Map Canvas with Custom Paint Markers
          Expanded(
            child: Stack(
              children: [
                Container(
                  color: const Color(0xFF0F172A),
                  width: double.infinity,
                  height: double.infinity,
                  child: AnimatedBuilder(
                    animation: _pulseController,
                    builder: (context, child) {
                      return CustomPaint(
                        painter: RealTimeGoogleMapPainter(
                          pulse: _pulseController.value,
                          requests: filtered,
                          zoomLevel: zoomLevel,
                          currentUserId: (auth.user?['_id'] ?? auth.user?['id'] ?? '').toString(),
                          currentUserName: (auth.user?['name'] ?? 'You').toString(),
                          currentUserIsDonor: auth.isDonor,
                          currentUserLat: auth.userLat,
                          currentUserLon: auth.userLon,
                          onMarkerTap: (req) => showBloodRequestPreviewModal(context, req),
                        ),
                      );
                    },
                  ),
                ),

                // Empty Map Overlay
                if (filtered.isEmpty)
                  Center(
                    child: Container(
                      padding: const EdgeInsets.all(16),
                      margin: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        color: const Color(0xFF1E293B).withOpacity(0.9),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: Colors.white10),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.map_outlined, color: Colors.grey, size: 40),
                          const SizedBox(height: 8),
                          Text(
                            'No nearby blood requests found within ${maxRadiusKm.toInt()} km.',
                            style: const TextStyle(color: Colors.grey, fontSize: 13),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E)),
                            onPressed: () => setState(() => maxRadiusKm = (maxRadiusKm + 15.0).clamp(1.0, 50.0)),
                            icon: const Icon(Icons.zoom_out_map, size: 16),
                            label: const Text('Expand Search Radius (+15 km)'),
                          )
                        ],
                      ),
                    ),
                  ),

                // Floating Map Controls (Zoom In/Out & My Location)
                Positioned(
                  right: 16,
                  bottom: 16,
                  child: Column(
                    children: [
                      FloatingActionButton.small(
                        heroTag: 'zoomIn',
                        backgroundColor: const Color(0xFF1E293B),
                        foregroundColor: Colors.white,
                        child: const Icon(Icons.add),
                        onPressed: () => setState(() => zoomLevel = (zoomLevel * 1.2).clamp(0.5, 3.0)),
                      ),
                      const SizedBox(height: 8),
                      FloatingActionButton.small(
                        heroTag: 'zoomOut',
                        backgroundColor: const Color(0xFF1E293B),
                        foregroundColor: Colors.white,
                        child: const Icon(Icons.remove),
                        onPressed: () => setState(() => zoomLevel = (zoomLevel / 1.2).clamp(0.5, 3.0)),
                      ),
                      const SizedBox(height: 8),
                      FloatingActionButton.small(
                        heroTag: 'reCenter',
                        backgroundColor: const Color(0xFFFF3E3E),
                        foregroundColor: Colors.white,
                        child: const Icon(Icons.my_location),
                        onPressed: () async {
                          if (auth.isDonor) {
                            await auth.fetchRealGpsFix(context, saveToProfile: true);
                          } else {
                            await auth.updateRequesterLiveLocation(context);
                          }
                          fetchMapRequests();
                        },
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Map Legend / Footer
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            color: const Color(0xFF1E293B),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    Row(
                      children: [
                        Container(width: 10, height: 10, decoration: const BoxDecoration(color: Color(0xFF38BDF8), shape: BoxShape.circle)),
                        const SizedBox(width: 5),
                        const Text('Requester (R)', style: TextStyle(fontSize: 11, color: Color(0xFF38BDF8))),
                      ],
                    ),
                    Row(
                      children: [
                        Container(width: 10, height: 10, decoration: const BoxDecoration(color: Color(0xFF10B981), shape: BoxShape.circle)),
                        const SizedBox(width: 5),
                        const Text('Donor (D)', style: TextStyle(fontSize: 11, color: Colors.greenAccent)),
                      ],
                    ),
                    Row(
                      children: [
                        Container(width: 10, height: 10, decoration: const BoxDecoration(color: Color(0xFFFF3E3E), shape: BoxShape.circle)),
                        const SizedBox(width: 5),
                        Text('Hospitals (${filtered.length})', style: const TextStyle(fontSize: 11, color: Colors.redAccent)),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  'Your GPS (${auth.isDonor ? 'Donor' : 'Requester'}): ${auth.userLat.toStringAsFixed(4)}, ${auth.userLon.toStringAsFixed(4)}',
                  style: const TextStyle(fontSize: 10, color: Colors.grey),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// Custom Painter: Real-Time Map Canvas with Independent Requester, Donor & Hospital Markers (No Duplicates)
class RealTimeGoogleMapPainter extends CustomPainter {
  final double pulse;
  final List<Map<String, dynamic>> requests;
  final double zoomLevel;
  final String currentUserId;
  final String currentUserName;
  final bool currentUserIsDonor;
  final double currentUserLat;
  final double currentUserLon;
  final Function(Map<String, dynamic>) onMarkerTap;

  RealTimeGoogleMapPainter({
    required this.pulse,
    required this.requests,
    required this.zoomLevel,
    this.currentUserId = '',
    this.currentUserName = 'You',
    this.currentUserIsDonor = false,
    this.currentUserLat = 0.0,
    this.currentUserLon = 0.0,
    required this.onMarkerTap,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final maxR = (size.width * 0.42) * zoomLevel;

    // Dark map grid background
    final paintGrid = Paint()
      ..color = const Color(0xFF1E293B)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.0;

    for (double r = maxR / 3; r <= maxR; r += maxR / 3) {
      canvas.drawCircle(center, r, paintGrid);
    }
    canvas.drawLine(Offset(center.dx - maxR, center.dy), Offset(center.dx + maxR, center.dy), paintGrid);
    canvas.drawLine(Offset(center.dx, center.dy - maxR), Offset(center.dx, center.dy + maxR), paintGrid);

    // Build deduplicated markers keyed by unique entity ID
    final Map<String, _LiveMapMarker> markerMap = {};
    final List<MapEntry<String, String>> donorToHospitalLinks = [];

    for (final req in requests) {
      final String reqId = (req['id'] ?? '').toString();
      final double? hLat = req['lat'] is num ? (req['lat'] as num).toDouble() : null;
      final double? hLon = req['lon'] is num ? (req['lon'] as num).toDouble() : null;
      final String hospKey = 'hosp:$reqId';
      if (hLat != null && hLon != null && (hLat != 0.0 || hLon != 0.0)) {
        markerMap[hospKey] = _LiveMapMarker(
          keyId: hospKey,
          kind: _LiveMarkerKind.hospital,
          lat: hLat,
          lon: hLon,
          label: '${req['hospitalName']} (${req['bloodGroup']})',
        );
      }

      final String rUserId = (req['requesterId'] ?? '').toString();
      final double? rLat = req['requesterLat'] is num ? (req['requesterLat'] as num).toDouble() : null;
      final double? rLon = req['requesterLon'] is num ? (req['requesterLon'] as num).toDouble() : null;
      if (rUserId.isNotEmpty && rLat != null && rLon != null && (rLat != 0.0 || rLon != 0.0)) {
        final String uKey = 'user:$rUserId';
        markerMap[uKey] = _LiveMapMarker(
          keyId: uKey,
          kind: _LiveMarkerKind.requester,
          lat: rLat,
          lon: rLon,
          label: '${req['requesterName'] ?? 'Requester'} (${rLat.toStringAsFixed(3)}, ${rLon.toStringAsFixed(3)})',
        );
      }

      final String dUserId = (req['acceptedDonorId'] ?? '').toString();
      final double? dLat = req['acceptedDonorLat'] is num ? (req['acceptedDonorLat'] as num).toDouble() : null;
      final double? dLon = req['acceptedDonorLon'] is num ? (req['acceptedDonorLon'] as num).toDouble() : null;
      if (dUserId.isNotEmpty && req['acceptedDonorLocationConsent'] == true && dLat != null && dLon != null && (dLat != 0.0 || dLon != 0.0)) {
        final String dKey = 'user:$dUserId';
        markerMap[dKey] = _LiveMapMarker(
          keyId: dKey,
          kind: _LiveMarkerKind.donor,
          lat: dLat,
          lon: dLon,
          label: '${req['acceptedDonorName'] ?? 'Donor'} (${dLat.toStringAsFixed(3)}, ${dLon.toStringAsFixed(3)})',
        );
        if (markerMap.containsKey(hospKey)) {
          donorToHospitalLinks.add(MapEntry(dKey, hospKey));
        }
      }
    }

    // Add logged-in user under their unique userId key so the same user never renders duplicate markers
    if ((currentUserLat != 0.0 || currentUserLon != 0.0)) {
      final String selfKey = currentUserId.isNotEmpty ? 'user:$currentUserId' : 'user:self';
      markerMap[selfKey] = _LiveMapMarker(
        keyId: selfKey,
        kind: currentUserIsDonor ? _LiveMarkerKind.donor : _LiveMarkerKind.requester,
        lat: currentUserLat,
        lon: currentUserLon,
        label: '$currentUserName (${currentUserIsDonor ? 'Donor' : 'Requester'})',
      );
    }

    final markers = markerMap.values.toList();
    if (markers.isEmpty) return;

    final projected = _projectGeoMarkers(markers, size, zoomLevel: zoomLevel);

    // Draw links between assigned donor and hospital destination
    for (final link in donorToHospitalLinks) {
      final Offset? fromPos = projected[link.key];
      final Offset? toPos = projected[link.value];
      if (fromPos != null && toPos != null) {
        canvas.drawLine(fromPos, toPos, Paint()..color = const Color(0xFF10B981).withOpacity(0.75)..strokeWidth = 2.0);
      }
    }

    for (final m in markers) {
      final Offset? pos = projected[m.keyId];
      if (pos != null) {
        _drawLiveMarkerPin(canvas, pos, m, pulse: pulse);
      }
    }
  }

  @override
  bool shouldRepaint(covariant RealTimeGoogleMapPainter oldDelegate) => true;
}

// 9. Nearby Blood Banks & Hospitals Screen (Real GPS + OpenStreetMap/Places + OSRM Route Navigation)
class BloodBanksTab extends StatefulWidget {
  const BloodBanksTab({super.key});

  @override
  State<BloodBanksTab> createState() => _BloodBanksTabState();
}

class _BloodBanksTabState extends State<BloodBanksTab> {
  final TextEditingController _searchController = TextEditingController();

  List<Map<String, dynamic>> allCenters = [];
  List<Map<String, dynamic>> bloodRequirements = [];
  bool isLoading = false;
  bool isLocating = false;
  bool showMap = false;
  bool showFilters = true;
  double mapZoom = 1.0;

  // Mode: 'All' (Hospitals & Blood Banks) | 'BloodNeeded' | 'DonateBlood'
  String activeMode = 'All';
  String selectedType = 'All'; // 'All' | 'Hospital' | 'BloodBank' | 'DonationCentre'
  String selectedBloodGroup = 'All';
  double maxDistanceKm = 5.0; // Initial search within 5 km, options for 10 km & 25 km
  String searchText = '';

  double? activeLat;
  double? activeLon;
  String activeAddress = '';
  String gpsStatusNote = '';
  String errorKind = 'none'; // 'none' | 'gps_permission' | 'gps_disabled' | 'gps_unavailable' | 'api_limit' | 'service_unavailable' | 'network_error' | 'api_error'
  String errorMessage = '';
  bool fromCache = false;
  DateTime? lastUpdatedAt;
  bool externalInventoryConnected = false;
  String dataProvider = '';
  int verifiedInventoryMatches = 0;
  int requiredUnits = 1;

  // Live Navigation & Route state (strictly separate from Donor->Requester tracking)
  Map<String, dynamic>? selectedFacility;
  List<List<double>> routePolyline = [];
  List<Map<String, dynamic>> routeSteps = [];
  double? routeDistanceKm;
  int? routeDurationMinutes;
  String routeProvider = '';
  bool isRouting = false;
  String routeError = '';
  bool isNavigating = false;
  StreamSubscription<dynamic>? _navGpsSub;
  DateTime? _lastRouteRefreshAt;
  double? _lastRoutedLat;
  double? _lastRoutedLon;

  @override
  void initState() {
    super.initState();
    _initLocationAndFetch();
  }

  @override
  void dispose() {
    _navGpsSub?.cancel();
    _navGpsSub = null;
    isNavigating = false;
    _searchController.dispose();
    super.dispose();
  }

  bool _hasValidCoords(double? lat, double? lon) {
    if (lat == null || lon == null) return false;
    return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && (lat != 0.0 || lon != 0.0);
  }

  Future<void> _initLocationAndFetch({bool forceRefresh = false}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (mounted) {
      setState(() {
        isLocating = true;
        errorKind = 'none';
        errorMessage = '';
        gpsStatusNote = '';
      });
    }

    double? resolvedLat = _hasValidCoords(auth.userLat, auth.userLon) ? auth.userLat : null;
    double? resolvedLon = resolvedLat != null ? auth.userLon : null;
    String resolvedAddr = auth.userAddress;

    final fix = await getBrowserGpsFix();
    if (!mounted) return;
    if (fix['ok'] == true) {
      final lat = (fix['lat'] as num).toDouble();
      final lon = (fix['lon'] as num).toDouble();
      String? area;
      if (auth.token.isNotEmpty) {
        area = await auth.reverseGeocodeCoords(lat, lon);
      }
      if (!mounted) return;
      resolvedLat = lat;
      resolvedLon = lon;
      resolvedAddr = (area != null && area.isNotEmpty)
          ? area
          : 'Live GPS (${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)})';
      auth.updateGpsLocation(lat, lon, resolvedAddr);
      if (auth.token.isNotEmpty) {
        auth.updateUserProfileWithResult({
          'coordinates': [lon, lat],
          if (area != null && area.isNotEmpty) 'address': area,
        });
      }
      gpsStatusNote = 'Live GPS active';
    } else if (fix['denied'] == true) {
      if (resolvedLat != null && resolvedLon != null) {
        gpsStatusNote = 'GPS permission denied — using saved profile location.';
      } else {
        setState(() {
          isLocating = false;
          isLoading = false;
          errorKind = 'gps_permission';
          errorMessage = (fix['error'] ??
                  'Location permission is required to discover nearby hospitals and blood banks.')
              .toString();
        });
        return;
      }
    } else if (fix['disabled'] == true && (resolvedLat == null || resolvedLon == null)) {
      setState(() {
        isLocating = false;
        isLoading = false;
        errorKind = 'gps_disabled';
        errorMessage = (fix['error'] ??
                'GPS location services are disabled. Turn on device Location and tap Refresh Location.')
            .toString();
      });
      return;
    } else if (resolvedLat == null || resolvedLon == null) {
      setState(() {
        isLocating = false;
        isLoading = false;
        errorKind = 'gps_unavailable';
        errorMessage = (fix['error'] ??
                'Unable to detect current GPS coordinates. Please check Location Services and retry.')
            .toString();
      });
      return;
    } else {
      gpsStatusNote = 'GPS unavailable — using saved profile location.';
    }

    if (!mounted) return;
    setState(() {
      activeLat = resolvedLat;
      activeLon = resolvedLon;
      activeAddress = resolvedAddr;
      isLocating = false;
    });

    await fetchCenters(forceRefresh: forceRefresh);
  }

  Future<void> fetchCenters({bool forceRefresh = false}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final double? lat = activeLat ?? (_hasValidCoords(auth.userLat, auth.userLon) ? auth.userLat : null);
    final double? lon = activeLon ?? (_hasValidCoords(auth.userLat, auth.userLon) ? auth.userLon : null);

    if (!_hasValidCoords(lat, lon)) {
      if (!mounted) return;
      setState(() {
        isLoading = false;
        errorKind = errorKind == 'gps_permission' ? 'gps_permission' : 'gps_unavailable';
        errorMessage = errorMessage.isNotEmpty
            ? errorMessage
            : 'Actual GPS latitude and longitude are required to find nearby facilities.';
      });
      return;
    }

    setState(() {
      isLoading = true;
      errorKind = 'none';
      errorMessage = '';
    });

    try {
      final queryParams = <String, String>{
        'lat': lat!.toString(),
        'lon': lon!.toString(),
        'radius': maxDistanceKm.toInt().toString(),
        if (searchText.trim().isNotEmpty) 'q': searchText.trim(),
        if (selectedType != 'All') 'type': selectedType,
        if (selectedBloodGroup != 'All') 'bloodGroup': selectedBloodGroup,
        if (forceRefresh) 'refresh': 'true',
      };
      final centersUri = Uri.parse('${auth.apiBaseUrl}/rewards/nearby-centers').replace(queryParameters: queryParams);
      final res = await http.get(
        centersUri,
        headers: {
          if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}',
        },
      ).timeout(const Duration(seconds: 35));

      if (res.statusCode == 401) {
        if (mounted) auth.logout();
        return;
      }

      final Map<String, dynamic> data = jsonDecode(res.body) as Map<String, dynamic>;
      if (!mounted) return;

      if (res.statusCode == 200 && data['success'] == true && data['centers'] is List) {
        final List<dynamic> list = data['centers'] as List<dynamic>;
        final List<dynamic> reqList = (data['bloodRequirements'] as List<dynamic>?) ?? [];
        final String resolvedAddr = (data['userReadableAddress'] ?? '').toString().trim();
        final DateTime? parsedUpdated = data['lastUpdatedAt'] != null
            ? DateTime.tryParse(data['lastUpdatedAt'].toString())
            : null;
        setState(() {
          fromCache = data['fromCache'] == true;
          lastUpdatedAt = parsedUpdated ?? DateTime.now();
          externalInventoryConnected = data['externalInventoryConnected'] == true;
          dataProvider = (data['provider'] ?? 'openstreetmap').toString();
          verifiedInventoryMatches = (data['verifiedInventoryMatches'] as num?)?.toInt() ?? 0;
          if (resolvedAddr.isNotEmpty) {
            activeAddress = resolvedAddr;
          }
          bloodRequirements = reqList
              .whereType<Map>()
              .map<Map<String, dynamic>>((r) => Map<String, dynamic>.from(r))
              .toList();
          allCenters = list.map<Map<String, dynamic>>((raw) {
            final c = Map<String, dynamic>.from(raw as Map);
            final Map<String, int> stock = {};
            if (c['stock'] is Map) {
              (c['stock'] as Map).forEach((k, v) {
                stock[k.toString()] = (v as num?)?.toInt() ?? 0;
              });
            }
            final double? cLat = (c['lat'] as num?)?.toDouble() ??
                (c['coordinates'] is List && (c['coordinates'] as List).length >= 2
                    ? ((c['coordinates'] as List)[1] as num?)?.toDouble()
                    : null);
            final double? cLon = (c['lon'] as num?)?.toDouble() ??
                (c['coordinates'] is List && (c['coordinates'] as List).length >= 2
                    ? ((c['coordinates'] as List)[0] as num?)?.toDouble()
                    : null);
            final double distVal = (c['distance'] as num?)?.toDouble() ?? 0.0;
            final String fType = (c['facilityType'] ?? c['type'] ?? 'Hospital').toString();
            final String normalizedType = fType == 'BloodBank'
                ? 'BloodBank'
                : (fType == 'DonationCentre' ? 'DonationCentre' : 'Hospital');
            final bool invVerified = c['inventoryVerified'] == true && stock.isNotEmpty;
            final int totalUnits = stock.values.fold<int>(0, (sum, v) => sum + v);

            return {
              'id': (c['id'] ?? c['placeKey'] ?? c['name'] ?? '').toString(),
              'placeKey': (c['placeKey'] ?? '').toString(),
              'name': (c['name'] ?? 'Healthcare Facility').toString(),
              'facilityType': normalizedType,
              'address': (c['address'] ?? '').toString(),
              'phone': (c['phone'] ?? '').toString(),
              'openingHours': (c['openingHours'] ?? '').toString(),
              'website': (c['website'] ?? '').toString(),
              'source': (c['source'] ?? 'openstreetmap').toString(),
              'bookingIntegrated': c['bookingIntegrated'] == true,
              'lat': cLat,
              'lon': cLon,
              'distance': distVal,
              'inventoryVerified': invVerified,
              'inventoryStale': c['inventoryStale'] == true,
              'inventoryLastUpdated': c['inventoryLastUpdated'],
              'stock': stock,
              'status': invVerified
                  ? (totalUnits > 0 ? 'Stock Available ($totalUnits units)' : 'Out of Stock')
                  : 'Availability Not Verified',
            };
          }).toList();
          isLoading = false;
        });
      } else {
        final String errType = (data['errorType'] ?? '').toString();
        setState(() {
          isLoading = false;
          errorKind = errType == 'GPS_REQUIRED'
              ? 'gps_unavailable'
              : (errType == 'RATE_LIMITED' || res.statusCode == 429
                  ? 'api_limit'
                  : (errType == 'UPSTREAM_ERROR' || res.statusCode == 503
                      ? 'service_unavailable'
                      : 'api_error'));
          errorMessage = (data['message'] ?? 'Unable to fetch nearby hospitals and blood banks.').toString();
        });
      }
    } on TimeoutException {
      if (!mounted) return;
      setState(() {
        isLoading = false;
        errorKind = 'service_unavailable';
        errorMessage = 'Nearby hospital directory took too long to respond. Please tap Retry.';
      });
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString().toLowerCase();
      final bool isNet = msg.contains('socket') || msg.contains('failed host') || msg.contains('clientexception');
      setState(() {
        isLoading = false;
        errorKind = isNet ? 'network_error' : 'api_error';
        errorMessage = isNet
            ? 'Backend server unavailable (${auth.apiBaseUrl}). Verify the backend is running and tap Retry.'
            : 'Unable to load nearby hospitals right now. Please tap Retry.';
      });
    }
  }

  List<Map<String, dynamic>> get _filteredCenters {
    final q = searchText.trim().toLowerCase();
    final filtered = allCenters.where((c) {
      if (activeMode == 'DonateBlood') {
        if (c['facilityType'] != 'BloodBank' && c['facilityType'] != 'DonationCentre') {
          return false;
        }
      } else if (selectedType != 'All' && c['facilityType'] != selectedType) {
        return false;
      }
      if ((c['distance'] as double) > maxDistanceKm) return false;
      if (q.isNotEmpty) {
        final name = (c['name'] ?? '').toString().toLowerCase();
        final addr = (c['address'] ?? '').toString().toLowerCase();
        if (!name.contains(q) && !addr.contains(q)) return false;
      }
      if (selectedBloodGroup != 'All' && c['inventoryVerified'] == true) {
        final stock = Map<String, int>.from(c['stock'] as Map);
        if ((stock[selectedBloodGroup] ?? 0) <= 0) return false;
      }
      return true;
    }).toList();

    filtered.sort((a, b) {
      if (selectedBloodGroup != 'All') {
        int rankOf(Map<String, dynamic> c) {
          if (c['inventoryVerified'] != true || c['inventoryStale'] == true) return 0;
          final int qty = (c['stock'] as Map)[selectedBloodGroup] ?? 0;
          if (qty >= requiredUnits) return 2;
          if (qty > 0) return 1;
          return 0;
        }
        final int diff = rankOf(b) - rankOf(a);
        if (diff != 0) return diff;
      }
      return (a['distance'] as double).compareTo(b['distance'] as double);
    });
    return filtered;
  }

  double _haversineLocalKm(double lat1, double lon1, double lat2, double lon2) {
    const double r = 6371.0;
    final double dLat = (lat2 - lat1) * math.pi / 180.0;
    final double dLon = (lon2 - lon1) * math.pi / 180.0;
    final double a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(lat1 * math.pi / 180.0) *
            math.cos(lat2 * math.pi / 180.0) *
            math.sin(dLon / 2) *
            math.sin(dLon / 2);
    return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a));
  }

  double _minDistToPolylineKm(double lat, double lon) {
    if (routePolyline.isEmpty) return 999.0;
    double best = 999.0;
    for (int i = 0; i < routePolyline.length; i += 3) {
      final pt = routePolyline[i];
      final d = _haversineLocalKm(lat, lon, pt[0], pt[1]);
      if (d < best) best = d;
    }
    return best;
  }

  Future<void> _selectFacilityForRoute(Map<String, dynamic> facility, {bool clearExistingNav = true}) async {
    if (clearExistingNav && selectedFacility?['id'] != facility['id'] && isNavigating) {
      _stopNavigation(silent: true);
    }

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final double? fromLat = activeLat;
    final double? fromLon = activeLon;
    final double? toLat = facility['lat'] as double?;
    final double? toLon = facility['lon'] as double?;

    setState(() {
      selectedFacility = facility;
      showMap = true;
      isRouting = true;
      routeError = '';
      if (clearExistingNav) {
        routePolyline = [];
        routeSteps = [];
        routeDistanceKm = null;
        routeDurationMinutes = null;
      }
    });

    if (!_hasValidCoords(fromLat, fromLon) || !_hasValidCoords(toLat, toLon)) {
      setState(() {
        isRouting = false;
        routeError = 'Valid GPS coordinates are needed for route calculation.';
      });
      return;
    }

    try {
      final routeUri = Uri.parse('${auth.apiBaseUrl}/rewards/route').replace(
        queryParameters: {
          'fromLat': fromLat!.toString(),
          'fromLon': fromLon!.toString(),
          'toLat': toLat!.toString(),
          'toLon': toLon!.toString(),
        },
      );
      final res = await http.get(
        routeUri,
        headers: {
          if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}',
        },
      ).timeout(const Duration(seconds: 12));
      final data = jsonDecode(res.body);
      if (!mounted) return;

      if (res.statusCode == 200 && data['success'] == true && data['route'] is Map) {
        final r = Map<String, dynamic>.from(data['route'] as Map);
        final rawPoly = (r['polyline'] as List<dynamic>?) ?? [];
        final parsedPoly = rawPoly
            .whereType<List>()
            .where((p) => p.length >= 2)
            .map((p) => [(p[0] as num).toDouble(), (p[1] as num).toDouble()])
            .toList();
        final rawSteps = (r['steps'] as List<dynamic>?) ?? [];
        setState(() {
          routePolyline = parsedPoly;
          routeSteps = rawSteps
              .whereType<Map>()
              .map((s) => Map<String, dynamic>.from(s))
              .toList();
          routeDistanceKm = (r['distanceKm'] as num?)?.toDouble();
          routeDurationMinutes = (r['durationMinutes'] as num?)?.toInt();
          routeProvider = (r['provider'] ?? 'osrm').toString();
          isRouting = false;
          _lastRouteRefreshAt = DateTime.now();
          _lastRoutedLat = fromLat;
          _lastRoutedLon = fromLon;
        });
      } else {
        setState(() {
          isRouting = false;
          routeError = (data['message'] ?? 'Unable to calculate route right now.').toString();
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        isRouting = false;
        routeError = 'Routing service unavailable. Check internet connection and retry.';
      });
    }
  }

  Future<void> _startInAppNavigation(Map<String, dynamic> facility) async {
    final fix = await getBrowserGpsFix();
    if (!mounted) return;
    if (fix['ok'] == true) {
      setState(() {
        activeLat = (fix['lat'] as num).toDouble();
        activeLon = (fix['lon'] as num).toDouble();
      });
    } else if (fix['denied'] == true || fix['disabled'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text((fix['error'] ?? 'GPS permission or Location Services required for live navigation.').toString()),
          backgroundColor: const Color(0xFFDC2626),
        ),
      );
      return;
    }

    await _selectFacilityForRoute(facility, clearExistingNav: false);
    if (!mounted) return;

    await _navGpsSub?.cancel();
    setState(() => isNavigating = true);

    _navGpsSub = watchBrowserGps(
      onFix: (lat, lon) async {
        if (!mounted || !isNavigating || selectedFacility == null) return;
        final double? destLat = selectedFacility!['lat'] as double?;
        final double? destLon = selectedFacility!['lon'] as double?;

        setState(() {
          activeLat = lat;
          activeLon = lon;
        });

        final double offRouteKm = _minDistToPolylineKm(lat, lon);
        final bool movedSinceRoute = _lastRoutedLat == null ||
            _lastRoutedLon == null ||
            _haversineLocalKm(lat, lon, _lastRoutedLat!, _lastRoutedLon!) > 0.06;
        final bool timeElapsed = _lastRouteRefreshAt == null ||
            DateTime.now().difference(_lastRouteRefreshAt!).inSeconds >= 15;

        if ((offRouteKm > 0.12 || (movedSinceRoute && timeElapsed)) && !isRouting) {
          await _selectFacilityForRoute(selectedFacility!, clearExistingNav: false);
        } else if (destLat != null && destLon != null && mounted) {
          final double directLeft = _haversineLocalKm(lat, lon, destLat, destLon);
          if (routeDistanceKm != null && directLeft < routeDistanceKm!) {
            setState(() {
              routeDistanceKm = double.parse(directLeft.toStringAsFixed(2));
            });
          }
        }
      },
      onError: (errMsg, denied) {
        if (!mounted) return;
        if (denied) {
          _stopNavigation(silent: true);
        }
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errMsg),
            backgroundColor: const Color(0xFFDC2626),
          ),
        );
      },
    );

    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Live navigation started to ${facility['name']}.'),
          backgroundColor: const Color(0xFF10B981),
        ),
      );
    }
  }

  void _stopNavigation({bool silent = false}) {
    _navGpsSub?.cancel();
    _navGpsSub = null;
    if (!mounted) {
      isNavigating = false;
      return;
    }
    if (silent) {
      isNavigating = false;
      return;
    }
    setState(() {
      isNavigating = false;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Navigation stopped. Live GPS tracking paused.'),
        backgroundColor: Color(0xFF475569),
      ),
    );
  }

  Future<void> _launchPhone(String phone, String name) async {
    final clean = phone.trim();
    if (clean.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Phone number is not listed for $name in the directory.'),
          backgroundColor: const Color(0xFF475569),
        ),
      );
      return;
    }
    final uri = Uri(scheme: 'tel', path: clean.replaceAll(RegExp(r'[^0-9+]'), ''));
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    } else if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Phone number for $name: $clean')),
      );
    }
  }

  Future<void> _launchDirections(Map<String, dynamic> center) async {
    double? originLat = _hasValidCoords(activeLat, activeLon) ? activeLat : null;
    double? originLon = originLat != null ? activeLon : null;

    if (originLat == null || originLon == null) {
      final fix = await getBrowserGpsFix();
      if (!mounted) return;
      if (fix['ok'] == true) {
        final fLat = (fix['lat'] as num?)?.toDouble();
        final fLon = (fix['lon'] as num?)?.toDouble();
        if (_hasValidCoords(fLat, fLon)) {
          originLat = fLat;
          originLon = fLon;
          setState(() {
            activeLat = fLat;
            activeLon = fLon;
          });
        }
      } else if (fix['denied'] == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Location permission is required to calculate Google Maps directions from your GPS location.'),
            backgroundColor: Color(0xFFEF4444),
          ),
        );
        return;
      }
    }

    if (originLat == null || originLon == null) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('GPS location unavailable. Tap Refresh Location to enable directions.'),
            backgroundColor: Color(0xFFEF4444),
          ),
        );
      }
      return;
    }

    final double? destLat = (center['lat'] as num?)?.toDouble();
    final double? destLon = (center['lon'] as num?)?.toDouble();
    final String rawName = (center['name'] ?? '').toString().trim();
    final String rawAddress = (center['address'] ?? '').toString().trim();

    String? destinationParam;
    if (_hasValidCoords(destLat, destLon)) {
      destinationParam = '$destLat,$destLon';
    } else {
      final combined = '$rawName $rawAddress'.trim();
      if (combined.isNotEmpty) {
        destinationParam = Uri.encodeComponent(combined);
      }
    }

    if (destinationParam == null) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Destination hospital coordinates or address unavailable.'),
            backgroundColor: Color(0xFFEF4444),
          ),
        );
      }
      return;
    }

    final uri = Uri.parse(
      'https://www.google.com/maps/dir/?api=1&origin=$originLat,$originLon&destination=$destinationParam&travelmode=driving&dir_action=navigate',
    );
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Unable to open Google Maps on this device.'),
          backgroundColor: Color(0xFFEF4444),
        ),
      );
    }
  }

  Future<void> _launchGoogleMapsPin(Map<String, dynamic> center) async {
    final double? lat = center['lat'] as double?;
    final double? lon = center['lon'] as double?;
    if (lat == null || lon == null) {
      await _launchDirections(center);
      return;
    }
    final uri = Uri.parse('https://www.google.com/maps/search/?api=1&query=$lat,$lon');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _showBookAppointmentDialog(Map<String, dynamic> center) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (!auth.isDonor || auth.token.isEmpty) return;

    DateTime selectedDate = DateTime.now().add(const Duration(days: 1));
    String donationType = 'Whole Blood';
    String bloodGroup = (auth.user?['bloodGroup'] ?? 'O+').toString();
    bool isBooking = false;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dialogCtx, setDialogState) => AlertDialog(
          backgroundColor: const Color(0xFF121620),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Text(
            'Book Donation Appointment',
            style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                center['name'].toString(),
                style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 14),
              ),
              if ((center['address'] ?? '').toString().isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    center['address'].toString(),
                    style: const TextStyle(color: Colors.grey, fontSize: 12),
                  ),
                ),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                value: donationType,
                dropdownColor: const Color(0xFF1E293B),
                style: const TextStyle(color: Colors.white, fontSize: 13),
                decoration: const InputDecoration(
                  labelText: 'Donation Type',
                  labelStyle: TextStyle(color: Colors.grey),
                  border: OutlineInputBorder(),
                ),
                items: const ['Whole Blood', 'Platelets', 'Plasma']
                    .map((t) => DropdownMenuItem(value: t, child: Text(t)))
                    .toList(),
                onChanged: (val) => setDialogState(() => donationType = val ?? 'Whole Blood'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  final picked = await showDatePicker(
                    context: dialogCtx,
                    initialDate: selectedDate,
                    firstDate: DateTime.now(),
                    lastDate: DateTime.now().add(const Duration(days: 90)),
                  );
                  if (picked != null) {
                    setDialogState(() => selectedDate = picked);
                  }
                },
                icon: const Icon(Icons.calendar_today, size: 16, color: Color(0xFF00D2FF)),
                label: Text(
                  'Date: ${formatDdMmYyyy(selectedDate.toIso8601String())}',
                  style: const TextStyle(color: Colors.white),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: isBooking ? null : () => Navigator.of(ctx).pop(),
              child: const Text('Cancel', style: TextStyle(color: Colors.grey)),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
              onPressed: isBooking
                  ? null
                  : () async {
                      setDialogState(() => isBooking = true);
                      try {
                        final idStr = (center['id'] ?? '').toString();
                        final placeKey = (center['placeKey'] ?? '').toString();
                        final res = await http.post(
                          Uri.parse('${auth.apiBaseUrl}/rewards/appointment'),
                          headers: {
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ${auth.token}',
                          },
                          body: jsonEncode({
                            if (RegExp(r'^[0-9a-fA-F]{24}$').hasMatch(idStr)) 'hospitalId': idStr,
                            if (placeKey.isNotEmpty) 'facilityPlaceKey': placeKey,
                            'hospitalName': center['name'],
                            'hospitalAddress': center['address'],
                            'donationDate': selectedDate.toIso8601String(),
                            'bloodGroup': bloodGroup,
                            'donationType': donationType,
                          }),
                        );
                        final data = jsonDecode(res.body);
                        if (dialogCtx.mounted) Navigator.of(ctx).pop();
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text((data['message'] ?? 'Appointment response received').toString()),
                            backgroundColor: res.statusCode == 201 && data['success'] == true
                                ? const Color(0xFF10B981)
                                : const Color(0xFFDC2626),
                            duration: const Duration(seconds: 4),
                          ),
                        );
                      } catch (_) {
                        if (dialogCtx.mounted) setDialogState(() => isBooking = false);
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Unable to book appointment. Please check connection.'),
                            backgroundColor: Color(0xFFDC2626),
                          ),
                        );
                      }
                    },
              child: isBooking
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Text('Confirm Booking'),
            ),
          ],
        ),
      ),
    );
  }

  void _showFacilitySheet(Map<String, dynamic> center) {
    final bool isBank = center['facilityType'] == 'BloodBank';
    final bool isCentre = center['facilityType'] == 'DonationCentre';
    final double? lat = center['lat'] as double?;
    final double? lon = center['lon'] as double?;
    final String phone = (center['phone'] ?? '').toString().trim();
    final String hours = (center['openingHours'] ?? '').toString().trim();
    final String address = (center['address'] ?? '').toString().trim();
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1C2032),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isBank ? Icons.water_drop : (isCentre ? Icons.volunteer_activism : Icons.local_hospital),
                  color: isBank ? const Color(0xFFDC2626) : (isCentre ? const Color(0xFF10B981) : const Color(0xFF2563EB)),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    center['name'].toString(),
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: const Color(0xFF2563EB).withOpacity(0.18),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    '${center['distance']} km',
                    style: const TextStyle(color: Color(0xFF93C5FD), fontWeight: FontWeight.bold, fontSize: 12),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              '📍 ${address.isNotEmpty ? address : 'Address not listed'}',
              style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 13),
            ),
            if (hours.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  '🕒 $hours',
                  style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                ),
              ),
            if (lat != null && lon != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  'Coordinates: ${lat.toStringAsFixed(5)}, ${lon.toStringAsFixed(5)}',
                  style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                ),
              ),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                phone.isNotEmpty ? '📞 $phone' : '📞 Phone number not available',
                style: TextStyle(
                  color: phone.isNotEmpty ? const Color(0xFF10B981) : const Color(0xFF94A3B8),
                  fontSize: 13,
                  fontWeight: phone.isNotEmpty ? FontWeight.w600 : FontWeight.normal,
                ),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF2563EB),
                      foregroundColor: Colors.white,
                      disabledBackgroundColor: const Color(0xFF2A314A),
                      disabledForegroundColor: Colors.white38,
                    ),
                    onPressed: phone.isNotEmpty
                        ? () {
                            Navigator.pop(ctx);
                            _launchPhone(phone, center['name'].toString());
                          }
                        : null,
                    icon: const Icon(Icons.phone, size: 16),
                    label: const Text('Call'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _launchDirections(center);
                    },
                    icon: const Icon(Icons.directions, size: 16),
                    label: const Text('Get Directions'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF93C5FD),
                  side: const BorderSide(color: Color(0xFF2563EB)),
                ),
                onPressed: () {
                  Navigator.pop(ctx);
                  _selectFacilityForRoute(center);
                },
                icon: const Icon(Icons.route, size: 16),
                label: const Text('Preview Route & ETA on Map'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _formatLastUpdatedLabel(DateTime? dt) {
    if (dt == null) return '';
    final local = dt.toLocal();
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    final dd = local.day.toString().padLeft(2, '0');
    final mo = local.month.toString().padLeft(2, '0');
    return '${fromCache ? 'Cached' : 'Updated'} $dd/$mo $hh:$mm';
  }

  Map<String, dynamic> _evaluateAvailability(Map<String, dynamic> center) {
    final bool invVerified = center['inventoryVerified'] == true;
    final bool isStale = center['inventoryStale'] == true;
    final stock = Map<String, int>.from(center['stock'] as Map);
    final dynamic rawUpdated = center['inventoryLastUpdated'];

    if (!invVerified || isStale || stock.isEmpty) {
      return {
        'label': 'Availability not verified',
        'color': const Color(0xFF94A3B8),
        'bgColor': const Color(0xFF151725),
        'units': null,
        'verified': false,
        'updatedText': '',
      };
    }

    int units = 0;
    if (selectedBloodGroup == 'All') {
      units = stock.values.fold<int>(0, (s, v) => s + v);
    } else {
      units = stock[selectedBloodGroup] ?? 0;
    }

    String updatedText = '';
    if (rawUpdated != null) {
      final parsed = DateTime.tryParse(rawUpdated.toString());
      if (parsed != null) {
        final local = parsed.toLocal();
        updatedText = '${formatDdMmYyyy(rawUpdated)} ${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
      }
    }

    if (units >= requiredUnits) {
      return {
        'label': 'Available',
        'color': const Color(0xFF10B981),
        'bgColor': const Color(0xFF064E3B),
        'units': units,
        'verified': true,
        'updatedText': updatedText,
      };
    }
    if (units > 0) {
      return {
        'label': 'Partially Available',
        'color': const Color(0xFFFBBF24),
        'bgColor': const Color(0xFF451A03),
        'units': units,
        'verified': true,
        'updatedText': updatedText,
      };
    }
    return {
      'label': 'Unavailable',
      'color': const Color(0xFFF87171),
      'bgColor': const Color(0xFF450A0A),
      'units': 0,
      'verified': true,
      'updatedText': updatedText,
    };
  }

  @override
  Widget build(BuildContext context) {
    final visible = _filteredCenters;
    final bool hasGps = _hasValidCoords(activeLat, activeLon);
    final String updatedBadge = _formatLastUpdatedLabel(lastUpdatedAt);
    final bool insideDashboard = MainDashboard.of(context) != null;

    return Material(
      color: const Color(0xFF151725),
      child: SafeArea(
        top: !insideDashboard,
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1100),
            child: LayoutBuilder(
              builder: (context, bodyConstraints) {
                final double maxControlsHeight = math.max(120.0, bodyConstraints.maxHeight * 0.50);
                return Column(
                  children: [
                    // 1. Header: Nearby Hospitals & Blood Banks (#251923)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      decoration: const BoxDecoration(
                        color: Color(0xFF251923),
                        border: Border(bottom: BorderSide(color: Colors.white10)),
                      ),
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(6),
                            decoration: BoxDecoration(
                              color: const Color(0xFFDC2626).withOpacity(0.18),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: const Icon(Icons.local_hospital, color: Color(0xFFDC2626), size: 18),
                          ),
                          const SizedBox(width: 10),
                          const Expanded(
                            child: Text(
                              'Nearby Hospitals & Blood Banks',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: showFilters ? 'Hide Filters' : 'Show Filters',
                            visualDensity: VisualDensity.compact,
                            icon: Icon(
                              showFilters ? Icons.filter_list_off : Icons.tune,
                              color: Colors.white70,
                              size: 20,
                            ),
                            onPressed: () => setState(() => showFilters = !showFilters),
                          ),
                          IconButton(
                            tooltip: 'Refresh Directory',
                            visualDensity: VisualDensity.compact,
                            icon: isLoading
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF2563EB)),
                                  )
                                : const Icon(Icons.refresh, color: Colors.white70, size: 20),
                            onPressed: isLoading ? null : () => fetchCenters(forceRefresh: true),
                          ),
                        ],
                      ),
                    ),

                    // 2 & 3. Current Location (readable address & GPS status) + Refresh Location button
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      decoration: BoxDecoration(
                        color: hasGps ? const Color(0xFF1C2032) : const Color(0xFF2B1822),
                        border: const Border(bottom: BorderSide(color: Colors.white10)),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            hasGps ? Icons.gps_fixed : Icons.location_off,
                            color: hasGps ? const Color(0xFF10B981) : const Color(0xFFDC2626),
                            size: 18,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  hasGps
                                      ? (activeAddress.isNotEmpty
                                          ? activeAddress
                                          : 'Detecting area address (${activeLat!.toStringAsFixed(4)}, ${activeLon!.toStringAsFixed(4)})')
                                      : 'GPS Location Needed',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: hasGps ? Colors.white : const Color(0xFFFCA5A5),
                                  ),
                                ),
                                if (hasGps || gpsStatusNote.isNotEmpty || updatedBadge.isNotEmpty)
                                  Text(
                                    [
                                      if (hasGps) '${activeLat!.toStringAsFixed(4)}° N, ${activeLon!.toStringAsFixed(4)}° E',
                                      if (updatedBadge.isNotEmpty) updatedBadge,
                                      if (gpsStatusNote.isNotEmpty) gpsStatusNote,
                                    ].join(' • '),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 11, color: Color(0xFFCBD5E1)),
                                  ),
                              ],
                            ),
                          ),
                          TextButton.icon(
                            style: TextButton.styleFrom(
                              foregroundColor: const Color(0xFF60A5FA),
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            onPressed: isLocating ? null : () => _initLocationAndFetch(forceRefresh: true),
                            icon: isLocating
                                ? const SizedBox(
                                    width: 13,
                                    height: 13,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF60A5FA)),
                                  )
                                : const Icon(Icons.my_location, size: 15),
                            label: const Text(
                              'Refresh Location',
                              style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold),
                            ),
                          ),
                        ],
                      ),
                    ),

                    // 4–7. Bounded Controls Block: Search -> List/Map Switch -> Radius -> Category Filters -> Separate Availability/Needed Strip
                    ConstrainedBox(
                      constraints: BoxConstraints(maxHeight: maxControlsHeight),
                      child: Container(
                        color: const Color(0xFF151725),
                        padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
                        child: SingleChildScrollView(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              // 4. Search hospital or blood bank
                              TextField(
                                controller: _searchController,
                                style: const TextStyle(color: Colors.white, fontSize: 13),
                                decoration: InputDecoration(
                                  hintText: 'Search hospital or blood bank...',
                                  hintStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                                  prefixIcon: const Icon(Icons.search, color: Color(0xFF94A3B8), size: 18),
                                  suffixIcon: searchText.isNotEmpty
                                      ? IconButton(
                                          icon: const Icon(Icons.clear, color: Color(0xFF94A3B8), size: 18),
                                          onPressed: () {
                                            _searchController.clear();
                                            setState(() => searchText = '');
                                            fetchCenters();
                                          },
                                        )
                                      : null,
                                  isDense: true,
                                  filled: true,
                                  fillColor: const Color(0xFF1C2032),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                                  border: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    borderSide: const BorderSide(color: Color(0xFF2A314A)),
                                  ),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    borderSide: const BorderSide(color: Color(0xFF2A314A)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    borderSide: const BorderSide(color: Color(0xFF2563EB), width: 1.5),
                                  ),
                                ),
                                onChanged: (val) => setState(() => searchText = val),
                                onSubmitted: (_) => fetchCenters(forceRefresh: true),
                              ),
                              const SizedBox(height: 8),

                              // 5. List View / Map View switch
                              Row(
                                children: [
                                  Expanded(
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(10),
                                      onTap: () {
                                        if (showMap) setState(() => showMap = false);
                                      },
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
                                        decoration: BoxDecoration(
                                          color: !showMap ? const Color(0xFF2563EB) : const Color(0xFF1C2032),
                                          borderRadius: BorderRadius.circular(10),
                                          border: Border.all(
                                            color: !showMap ? const Color(0xFF2563EB) : const Color(0xFF2A314A),
                                          ),
                                        ),
                                        child: Row(
                                          mainAxisAlignment: MainAxisAlignment.center,
                                          children: [
                                            Icon(
                                              Icons.view_list_rounded,
                                              size: 16,
                                              color: !showMap ? Colors.white : const Color(0xFF94A3B8),
                                            ),
                                            const SizedBox(width: 5),
                                            Flexible(
                                              child: Text(
                                                'List View (${visible.length})',
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.bold,
                                                  color: !showMap ? Colors.white : const Color(0xFFCBD5E1),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(10),
                                      onTap: () {
                                        if (!showMap) setState(() => showMap = true);
                                      },
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
                                        decoration: BoxDecoration(
                                          color: showMap ? const Color(0xFF2563EB) : const Color(0xFF1C2032),
                                          borderRadius: BorderRadius.circular(10),
                                          border: Border.all(
                                            color: showMap ? const Color(0xFF2563EB) : const Color(0xFF2A314A),
                                          ),
                                        ),
                                        child: Row(
                                          mainAxisAlignment: MainAxisAlignment.center,
                                          children: [
                                            Icon(
                                              Icons.map_rounded,
                                              size: 16,
                                              color: showMap ? Colors.white : const Color(0xFF94A3B8),
                                            ),
                                            const SizedBox(width: 5),
                                            Flexible(
                                              child: Text(
                                                'Map View',
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.bold,
                                                  color: showMap ? Colors.white : const Color(0xFFCBD5E1),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),

                              if (showFilters) ...[
                                const SizedBox(height: 8),
                                // 6. Search radius: 5 km, 10 km and 25 km
                                SingleChildScrollView(
                                  scrollDirection: Axis.horizontal,
                                  child: Row(
                                    children: [
                                      const Text(
                                        'Radius:',
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: Color(0xFFCBD5E1),
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      for (final km in const [5.0, 10.0, 25.0])
                                        Padding(
                                          padding: const EdgeInsets.only(right: 6),
                                          child: ChoiceChip(
                                            visualDensity: VisualDensity.compact,
                                            label: Text('${km.toInt()} km', style: const TextStyle(fontSize: 11)),
                                            selected: maxDistanceKm == km,
                                            selectedColor: const Color(0xFFDC2626).withOpacity(0.25),
                                            backgroundColor: const Color(0xFF1C2032),
                                            side: BorderSide(
                                              color: maxDistanceKm == km ? const Color(0xFFDC2626) : const Color(0xFF2A314A),
                                            ),
                                            labelStyle: TextStyle(
                                              color: maxDistanceKm == km ? const Color(0xFFFCA5A5) : const Color(0xFFCBD5E1),
                                              fontWeight: FontWeight.bold,
                                            ),
                                            onSelected: (_) {
                                              setState(() => maxDistanceKm = km);
                                              fetchCenters(forceRefresh: true);
                                            },
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 6),
                                // 7. Facility category filters: All, Hospitals, Blood Banks, Donation Centres
                                SingleChildScrollView(
                                  scrollDirection: Axis.horizontal,
                                  child: Row(
                                    children: [
                                      for (final entry in const [
                                        ['All', 'All'],
                                        ['Hospital', 'Hospitals'],
                                        ['BloodBank', 'Blood Banks'],
                                        ['DonationCentre', 'Donation Centres'],
                                      ])
                                        Padding(
                                          padding: const EdgeInsets.only(right: 6),
                                          child: ChoiceChip(
                                            visualDensity: VisualDensity.compact,
                                            label: Text(entry[1], style: const TextStyle(fontSize: 11)),
                                            selected: activeMode == 'All' && selectedType == entry[0],
                                            selectedColor: entry[0] == 'BloodBank'
                                                ? const Color(0xFFDC2626).withOpacity(0.25)
                                                : (entry[0] == 'DonationCentre'
                                                    ? const Color(0xFF10B981).withOpacity(0.25)
                                                    : const Color(0xFF2563EB).withOpacity(0.28)),
                                            backgroundColor: const Color(0xFF1C2032),
                                            side: BorderSide(
                                              color: activeMode == 'All' && selectedType == entry[0]
                                                  ? (entry[0] == 'BloodBank'
                                                      ? const Color(0xFFDC2626)
                                                      : (entry[0] == 'DonationCentre'
                                                          ? const Color(0xFF10B981)
                                                          : const Color(0xFF2563EB)))
                                                  : const Color(0xFF2A314A),
                                            ),
                                            labelStyle: TextStyle(
                                              color: activeMode == 'All' && selectedType == entry[0]
                                                  ? Colors.white
                                                  : const Color(0xFFCBD5E1),
                                              fontWeight: FontWeight.bold,
                                            ),
                                            onSelected: (_) => setState(() {
                                              activeMode = 'All';
                                              selectedType = entry[0];
                                            }),
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 6),
                                // Separate Verified Blood Availability & Verified Requirements Strip
                                SingleChildScrollView(
                                  scrollDirection: Axis.horizontal,
                                  child: Row(
                                    children: [
                                      for (final mode in const [
                                        ['All', '🏥 Directory'],
                                        ['Availability', '🩸 Blood Availability'],
                                        ['BloodNeeded', '🚨 Blood Requirements'],
                                      ])
                                        Padding(
                                          padding: const EdgeInsets.only(right: 6),
                                          child: ChoiceChip(
                                            visualDensity: VisualDensity.compact,
                                            label: Text(mode[1], style: const TextStyle(fontSize: 11)),
                                            selected: activeMode == mode[0],
                                            selectedColor: mode[0] == 'BloodNeeded'
                                                ? const Color(0xFFDC2626).withOpacity(0.25)
                                                : (mode[0] == 'Availability'
                                                    ? const Color(0xFF10B981).withOpacity(0.22)
                                                    : const Color(0xFF2563EB).withOpacity(0.25)),
                                            backgroundColor: const Color(0xFF1C2032),
                                            side: BorderSide(
                                              color: activeMode == mode[0]
                                                  ? (mode[0] == 'BloodNeeded'
                                                      ? const Color(0xFFDC2626)
                                                      : (mode[0] == 'Availability'
                                                          ? const Color(0xFF10B981)
                                                          : const Color(0xFF2563EB)))
                                                  : const Color(0xFF2A314A),
                                            ),
                                            labelStyle: TextStyle(
                                              color: activeMode == mode[0] ? Colors.white : const Color(0xFF94A3B8),
                                              fontWeight: FontWeight.bold,
                                            ),
                                            onSelected: (_) => setState(() => activeMode = mode[0]),
                                          ),
                                        ),
                                      if (activeMode == 'Availability') ...[
                                        const SizedBox(width: 4),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFF1C2032),
                                            borderRadius: BorderRadius.circular(8),
                                            border: Border.all(color: const Color(0xFF2A314A)),
                                          ),
                                          child: DropdownButton<String>(
                                            isDense: true,
                                            value: selectedBloodGroup,
                                            dropdownColor: const Color(0xFF1C2032),
                                            style: const TextStyle(color: Colors.white, fontSize: 11),
                                            underline: const SizedBox.shrink(),
                                            items: ['All', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                                                .map((bg) => DropdownMenuItem(value: bg, child: Text('Blood: $bg')))
                                                .toList(),
                                            onChanged: (val) {
                                              setState(() => selectedBloodGroup = val ?? 'All');
                                              fetchCenters();
                                            },
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFF1C2032),
                                            borderRadius: BorderRadius.circular(8),
                                            border: Border.all(color: const Color(0xFF2A314A)),
                                          ),
                                          child: DropdownButton<int>(
                                            isDense: true,
                                            value: requiredUnits,
                                            dropdownColor: const Color(0xFF1C2032),
                                            style: const TextStyle(color: Colors.white, fontSize: 11),
                                            underline: const SizedBox.shrink(),
                                            items: [1, 2, 3, 4, 5]
                                                .map((u) => DropdownMenuItem(value: u, child: Text('Units: $u')))
                                                .toList(),
                                            onChanged: (val) => setState(() => requiredUnits = val ?? 1),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                    const Divider(height: 1, color: Colors.white10),

                    // Separate Unverified Blood Availability Notice (only in Blood Availability mode when not connected)
                    if (activeMode == 'Availability' && !externalInventoryConnected && visible.isNotEmpty)
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                        color: const Color(0xFF251923),
                        child: Wrap(
                          spacing: 10,
                          runSpacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            const Text(
                              'Availability not verified — no live external blood inventory integration connected.',
                              style: TextStyle(color: Color(0xFFFDE68A), fontSize: 11),
                            ),
                            if (insideDashboard && !Provider.of<AuthProvider>(context, listen: false).isDonor)
                              OutlinedButton.icon(
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFFFCA5A5),
                                  side: const BorderSide(color: Color(0xFFDC2626)),
                                  visualDensity: VisualDensity.compact,
                                ),
                                onPressed: () => MainDashboard.of(context)?.changeTab(1),
                                icon: const Icon(Icons.people, size: 14),
                                label: const Text('Request Compatible Donors', style: TextStyle(fontSize: 11)),
                              ),
                          ],
                        ),
                      ),

                    // 8. Main Content: Loading / Error / Blood Requirements / Empty State / Facility Cards or Map View
                    Expanded(
                      child: (isLoading || isLocating) && allCenters.isEmpty
                          ? LayoutBuilder(
                              builder: (context, c) => SingleChildScrollView(
                                child: ConstrainedBox(
                                  constraints: BoxConstraints(minHeight: c.maxHeight),
                                  child: const Center(
                                    child: Padding(
                                      padding: EdgeInsets.all(24),
                                      child: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          CircularProgressIndicator(color: Color(0xFF2563EB)),
                                          SizedBox(height: 12),
                                          Text(
                                            'Searching nearby hospitals and blood banks...',
                                            textAlign: TextAlign.center,
                                            style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 13),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            )
                          : errorKind != 'none' && allCenters.isEmpty
                              ? LayoutBuilder(
                                  builder: (context, c) => SingleChildScrollView(
                                    child: ConstrainedBox(
                                      constraints: BoxConstraints(minHeight: c.maxHeight),
                                      child: Center(
                                        child: Padding(
                                          padding: const EdgeInsets.all(24),
                                          child: Column(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Icon(
                                                errorKind == 'gps_permission'
                                                    ? Icons.location_disabled
                                                    : (errorKind == 'gps_disabled' || errorKind == 'gps_unavailable'
                                                        ? Icons.gps_off
                                                        : (errorKind == 'api_limit'
                                                            ? Icons.hourglass_top
                                                            : Icons.cloud_off)),
                                                color: const Color(0xFFDC2626),
                                                size: 46,
                                              ),
                                              const SizedBox(height: 12),
                                              Text(
                                                errorKind == 'gps_permission'
                                                    ? 'GPS Location Permission Needed'
                                                    : (errorKind == 'gps_disabled'
                                                        ? 'Device GPS Disabled'
                                                        : (errorKind == 'gps_unavailable'
                                                            ? 'GPS Signal Unavailable'
                                                            : (errorKind == 'api_limit'
                                                                ? 'Directory API Limit Reached'
                                                                : (errorKind == 'network_error'
                                                                    ? 'Internet Connection Unavailable'
                                                                    : 'Online Service Unavailable')))),
                                                textAlign: TextAlign.center,
                                                style: const TextStyle(
                                                  color: Colors.white,
                                                  fontSize: 16,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              const SizedBox(height: 8),
                                              Text(
                                                errorMessage,
                                                textAlign: TextAlign.center,
                                                style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 13),
                                              ),
                                              const SizedBox(height: 16),
                                              Wrap(
                                                spacing: 10,
                                                runSpacing: 10,
                                                alignment: WrapAlignment.center,
                                                children: [
                                                  ElevatedButton.icon(
                                                    style: ElevatedButton.styleFrom(
                                                      backgroundColor: const Color(0xFF2563EB),
                                                      foregroundColor: Colors.white,
                                                    ),
                                                    onPressed: () => fetchCenters(forceRefresh: true),
                                                    icon: const Icon(Icons.refresh, size: 16),
                                                    label: const Text('Retry'),
                                                  ),
                                                  OutlinedButton.icon(
                                                    style: OutlinedButton.styleFrom(
                                                      foregroundColor: const Color(0xFF93C5FD),
                                                      side: const BorderSide(color: Color(0xFF2563EB)),
                                                    ),
                                                    onPressed: () => _initLocationAndFetch(forceRefresh: true),
                                                    icon: const Icon(Icons.my_location, size: 16),
                                                    label: const Text('Refresh Location'),
                                                  ),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                )
                              : activeMode == 'BloodNeeded'
                                  ? (bloodRequirements.isEmpty
                                      ? LayoutBuilder(
                                          builder: (context, c) => SingleChildScrollView(
                                            child: ConstrainedBox(
                                              constraints: BoxConstraints(minHeight: c.maxHeight),
                                              child: Center(
                                                child: Padding(
                                                  padding: const EdgeInsets.all(24),
                                                  child: Column(
                                                    mainAxisSize: MainAxisSize.min,
                                                    children: [
                                                      const Icon(Icons.water_drop_outlined, color: Color(0xFFDC2626), size: 46),
                                                      const SizedBox(height: 12),
                                                      const Text(
                                                        'No verified active requirements',
                                                        textAlign: TextAlign.center,
                                                        style: TextStyle(
                                                          color: Colors.white,
                                                          fontWeight: FontWeight.bold,
                                                          fontSize: 15,
                                                        ),
                                                      ),
                                                      const SizedBox(height: 6),
                                                      Text(
                                                        'Only verified hospital requirements within ${maxDistanceKm.toInt()} km are shown here.',
                                                        textAlign: TextAlign.center,
                                                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                                                      ),
                                                      const SizedBox(height: 14),
                                                      OutlinedButton.icon(
                                                        style: OutlinedButton.styleFrom(
                                                          foregroundColor: const Color(0xFF93C5FD),
                                                          side: const BorderSide(color: Color(0xFF2563EB)),
                                                        ),
                                                        onPressed: () => fetchCenters(forceRefresh: true),
                                                        icon: const Icon(Icons.refresh, size: 16),
                                                        label: const Text('Retry'),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        )
                                      : ListView.builder(
                                          padding: const EdgeInsets.all(12),
                                          itemCount: bloodRequirements.length,
                                          itemBuilder: (ctx, i) {
                                            final req = bloodRequirements[i];
                                            final String phone = (req['contactPhone'] ?? '').toString().trim();
                                            final String reqDate = formatDdMmYyyy(req['createdAt']);
                                            final Map<String, dynamic> targetCenter = {
                                              'id': req['id'],
                                              'name': req['hospitalName'],
                                              'facilityType': 'Hospital',
                                              'address': req['address'],
                                              'phone': phone,
                                              'lat': req['lat'],
                                              'lon': req['lon'],
                                              'distance': req['distance'],
                                            };
                                            return Card(
                                              color: const Color(0xFF1C2032),
                                              margin: const EdgeInsets.only(bottom: 12),
                                              shape: RoundedRectangleBorder(
                                                borderRadius: BorderRadius.circular(14),
                                                side: BorderSide(color: const Color(0xFFDC2626).withOpacity(0.45)),
                                              ),
                                              child: Padding(
                                                padding: const EdgeInsets.all(14),
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Row(
                                                      children: [
                                                        CircleAvatar(
                                                          backgroundColor: const Color(0xFFDC2626).withOpacity(0.2),
                                                          child: Text(
                                                            (req['bloodGroup'] ?? 'O+').toString(),
                                                            style: const TextStyle(
                                                              color: Color(0xFFFCA5A5),
                                                              fontWeight: FontWeight.bold,
                                                              fontSize: 12,
                                                            ),
                                                          ),
                                                        ),
                                                        const SizedBox(width: 10),
                                                        Expanded(
                                                          child: Column(
                                                            crossAxisAlignment: CrossAxisAlignment.start,
                                                            children: [
                                                              Text(
                                                                req['hospitalName'].toString(),
                                                                style: const TextStyle(
                                                                  color: Colors.white,
                                                                  fontWeight: FontWeight.bold,
                                                                  fontSize: 15,
                                                                ),
                                                              ),
                                                              Text(
                                                                '${req['unitsRequired']} unit(s) required • ${req['distance']} km • Verified: ${req['status']}',
                                                                style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11),
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                      ],
                                                    ),
                                                    const SizedBox(height: 8),
                                                    Text(
                                                      '📍 ${req['address']}',
                                                      style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                                                    ),
                                                    const SizedBox(height: 3),
                                                    Text(
                                                      '🕒 Last updated: $reqDate',
                                                      style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                                                    ),
                                                    const SizedBox(height: 3),
                                                    Text(
                                                      phone.isNotEmpty ? '📞 $phone' : '📞 Phone number not available',
                                                      style: TextStyle(
                                                        color: phone.isNotEmpty ? const Color(0xFF10B981) : const Color(0xFF94A3B8),
                                                        fontSize: 12,
                                                      ),
                                                    ),
                                                    const SizedBox(height: 10),
                                                    Row(
                                                      children: [
                                                        Expanded(
                                                          child: ElevatedButton.icon(
                                                            style: ElevatedButton.styleFrom(
                                                              backgroundColor: const Color(0xFF2563EB),
                                                              foregroundColor: Colors.white,
                                                              disabledBackgroundColor: const Color(0xFF2A314A),
                                                              disabledForegroundColor: Colors.white38,
                                                            ),
                                                            onPressed: phone.isNotEmpty
                                                                ? () => _launchPhone(phone, req['hospitalName'].toString())
                                                                : null,
                                                            icon: const Icon(Icons.phone, size: 15),
                                                            label: const Text('Call'),
                                                          ),
                                                        ),
                                                        const SizedBox(width: 8),
                                                        Expanded(
                                                          child: ElevatedButton.icon(
                                                            style: ElevatedButton.styleFrom(
                                                              backgroundColor: const Color(0xFF10B981),
                                                              foregroundColor: Colors.white,
                                                            ),
                                                            onPressed: () => _launchDirections(targetCenter),
                                                            icon: const Icon(Icons.directions, size: 15),
                                                            label: const Text('Get Directions'),
                                                          ),
                                                        ),
                                                      ],
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            );
                                          },
                                        ))
                                  : visible.isEmpty
                                      ? LayoutBuilder(
                                          builder: (context, c) => SingleChildScrollView(
                                            child: ConstrainedBox(
                                              constraints: BoxConstraints(minHeight: c.maxHeight),
                                              child: Center(
                                                child: Padding(
                                                  padding: const EdgeInsets.all(24),
                                                  child: Column(
                                                    mainAxisSize: MainAxisSize.min,
                                                    children: [
                                                      const Icon(Icons.local_hospital_outlined, color: Color(0xFF60A5FA), size: 46),
                                                      const SizedBox(height: 12),
                                                      Text(
                                                        'No genuine nearby facilities found within ${maxDistanceKm.toInt()} km.',
                                                        textAlign: TextAlign.center,
                                                        style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w600),
                                                      ),
                                                      const SizedBox(height: 6),
                                                      const Text(
                                                        'Try expanding your search radius or retrying when online services are reachable.',
                                                        textAlign: TextAlign.center,
                                                        style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                                                      ),
                                                      const SizedBox(height: 16),
                                                      Wrap(
                                                        spacing: 10,
                                                        runSpacing: 10,
                                                        alignment: WrapAlignment.center,
                                                        children: [
                                                          if (maxDistanceKm < 25.0)
                                                            ElevatedButton.icon(
                                                              style: ElevatedButton.styleFrom(
                                                                backgroundColor: const Color(0xFF2563EB),
                                                                foregroundColor: Colors.white,
                                                              ),
                                                              onPressed: () {
                                                                setState(() => maxDistanceKm = maxDistanceKm < 10.0 ? 10.0 : 25.0);
                                                                fetchCenters(forceRefresh: true);
                                                              },
                                                              icon: const Icon(Icons.zoom_out_map, size: 16),
                                                              label: const Text('Expand Radius'),
                                                            ),
                                                          OutlinedButton.icon(
                                                            style: OutlinedButton.styleFrom(
                                                              foregroundColor: const Color(0xFF93C5FD),
                                                              side: const BorderSide(color: Color(0xFF2563EB)),
                                                            ),
                                                            onPressed: () => fetchCenters(forceRefresh: true),
                                                            icon: const Icon(Icons.refresh, size: 16),
                                                            label: const Text('Retry'),
                                                          ),
                                                        ],
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ),
                                        )
                                      : Column(
                                          children: [
                                            // Compact Closable Route Preview Banner (shown only after selecting a hospital route)
                                            if (selectedFacility != null)
                                              Container(
                                                margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                                                padding: const EdgeInsets.all(10),
                                                decoration: BoxDecoration(
                                                  color: const Color(0xFF1C2032),
                                                  borderRadius: BorderRadius.circular(12),
                                                  border: Border.all(
                                                    color: isNavigating
                                                        ? const Color(0xFF10B981)
                                                        : const Color(0xFF2563EB),
                                                  ),
                                                ),
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Row(
                                                      children: [
                                                        Icon(
                                                          isNavigating ? Icons.navigation : Icons.route,
                                                          color: isNavigating ? const Color(0xFF10B981) : const Color(0xFF60A5FA),
                                                          size: 18,
                                                        ),
                                                        const SizedBox(width: 8),
                                                        Expanded(
                                                          child: Text(
                                                            isNavigating
                                                                ? 'Navigating to ${selectedFacility!['name']}'
                                                                : 'Route to ${selectedFacility!['name']}',
                                                            style: const TextStyle(
                                                              color: Colors.white,
                                                              fontWeight: FontWeight.bold,
                                                              fontSize: 13,
                                                            ),
                                                            overflow: TextOverflow.ellipsis,
                                                          ),
                                                        ),
                                                        IconButton(
                                                          padding: EdgeInsets.zero,
                                                          constraints: const BoxConstraints(),
                                                          icon: const Icon(Icons.close, color: Color(0xFF94A3B8), size: 18),
                                                          onPressed: () {
                                                            _stopNavigation(silent: true);
                                                            setState(() {
                                                              selectedFacility = null;
                                                              routePolyline = [];
                                                              routeSteps = [];
                                                              routeDistanceKm = null;
                                                              routeDurationMinutes = null;
                                                              routeError = '';
                                                            });
                                                          },
                                                        ),
                                                      ],
                                                    ),
                                                    const SizedBox(height: 4),
                                                    if (isRouting)
                                                      const Text(
                                                        'Calculating real route & ETA...',
                                                        style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                                                      )
                                                    else if (routeError.isNotEmpty)
                                                      Text(
                                                        routeError,
                                                        style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12),
                                                      )
                                                    else if (routeDistanceKm != null && routeDurationMinutes != null)
                                                      Text(
                                                        'Distance: ${routeDistanceKm!.toStringAsFixed(1)} km • ETA: $routeDurationMinutes min (${TimeOfDay.fromDateTime(DateTime.now().add(Duration(minutes: routeDurationMinutes!))).format(context)}) • ${routeProvider.toUpperCase()}',
                                                        style: const TextStyle(
                                                          color: Color(0xFF34D399),
                                                          fontWeight: FontWeight.w600,
                                                          fontSize: 12,
                                                        ),
                                                      ),
                                                    const SizedBox(height: 8),
                                                    Wrap(
                                                      spacing: 8,
                                                      runSpacing: 6,
                                                      children: [
                                                        ElevatedButton.icon(
                                                          style: ElevatedButton.styleFrom(
                                                            backgroundColor: const Color(0xFF10B981),
                                                            foregroundColor: Colors.white,
                                                          ),
                                                          onPressed: () => _launchDirections(selectedFacility!),
                                                          icon: const Icon(Icons.directions, size: 15),
                                                          label: const Text('Start Google Maps Navigation'),
                                                        ),
                                                        if (!isNavigating)
                                                          OutlinedButton.icon(
                                                            style: OutlinedButton.styleFrom(
                                                              foregroundColor: const Color(0xFF93C5FD),
                                                              side: const BorderSide(color: Color(0xFF2563EB)),
                                                            ),
                                                            onPressed: () => _startInAppNavigation(selectedFacility!),
                                                            icon: const Icon(Icons.play_arrow, size: 16),
                                                            label: const Text('Live Route'),
                                                          )
                                                        else
                                                          ElevatedButton.icon(
                                                            style: ElevatedButton.styleFrom(
                                                              backgroundColor: const Color(0xFFDC2626),
                                                              foregroundColor: Colors.white,
                                                            ),
                                                            onPressed: _stopNavigation,
                                                            icon: const Icon(Icons.stop, size: 16),
                                                            label: const Text('Stop Route'),
                                                          ),
                                                      ],
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            if (showMap && hasGps)
                                              Expanded(
                                                child: Container(
                                                  margin: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                                                  decoration: BoxDecoration(
                                                    color: const Color(0xFF1C2032),
                                                    borderRadius: BorderRadius.circular(14),
                                                    border: Border.all(color: const Color(0xFF2A314A)),
                                                  ),
                                                  child: ClipRRect(
                                                    borderRadius: BorderRadius.circular(14),
                                                    child: Stack(
                                                      children: [
                                                        InteractiveViewer(
                                                          minScale: 0.8,
                                                          maxScale: 4.0,
                                                          child: SizedBox(
                                                            width: double.infinity,
                                                            height: double.infinity,
                                                            child: CustomPaint(
                                                              painter: NearbyFacilitiesMapPainter(
                                                                userLat: activeLat!,
                                                                userLon: activeLon!,
                                                                facilities: visible,
                                                                selectedFacilityId: selectedFacility?['id']?.toString(),
                                                                routePolyline: routePolyline,
                                                                zoomLevel: mapZoom,
                                                              ),
                                                            ),
                                                          ),
                                                        ),
                                                        Positioned(
                                                          left: 10,
                                                          bottom: 8,
                                                          child: Container(
                                                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                                            decoration: BoxDecoration(
                                                              color: const Color(0xE6151725),
                                                              borderRadius: BorderRadius.circular(8),
                                                              border: Border.all(color: Colors.white12),
                                                            ),
                                                            child: const Wrap(
                                                              spacing: 8,
                                                              runSpacing: 4,
                                                              crossAxisAlignment: WrapCrossAlignment.center,
                                                              children: [
                                                                Row(
                                                                  mainAxisSize: MainAxisSize.min,
                                                                  children: [
                                                                    Icon(Icons.circle, color: Color(0xFF38BDF8), size: 9),
                                                                    SizedBox(width: 4),
                                                                    Text('You', style: TextStyle(color: Colors.white, fontSize: 10)),
                                                                  ],
                                                                ),
                                                                Row(
                                                                  mainAxisSize: MainAxisSize.min,
                                                                  children: [
                                                                    Icon(Icons.square, color: Color(0xFF2563EB), size: 9),
                                                                    SizedBox(width: 4),
                                                                    Text('Hospital', style: TextStyle(color: Colors.white70, fontSize: 10)),
                                                                  ],
                                                                ),
                                                                Row(
                                                                  mainAxisSize: MainAxisSize.min,
                                                                  children: [
                                                                    Icon(Icons.circle, color: Color(0xFFDC2626), size: 9),
                                                                    SizedBox(width: 4),
                                                                    Text('Blood Bank', style: TextStyle(color: Colors.white70, fontSize: 10)),
                                                                  ],
                                                                ),
                                                                Row(
                                                                  mainAxisSize: MainAxisSize.min,
                                                                  children: [
                                                                    Icon(Icons.circle, color: Color(0xFF10B981), size: 9),
                                                                    SizedBox(width: 4),
                                                                    Text('Centre', style: TextStyle(color: Colors.white70, fontSize: 10)),
                                                                  ],
                                                                ),
                                                              ],
                                                            ),
                                                          ),
                                                        ),
                                                        Positioned(
                                                          right: 8,
                                                          top: 8,
                                                          child: Column(
                                                            children: [
                                                              InkWell(
                                                                onTap: () => setState(() => mapZoom = (mapZoom * 1.25).clamp(0.7, 3.0)),
                                                                child: Container(
                                                                  padding: const EdgeInsets.all(6),
                                                                  decoration: BoxDecoration(
                                                                    color: const Color(0xFF151725),
                                                                    borderRadius: BorderRadius.circular(8),
                                                                    border: Border.all(color: Colors.white12),
                                                                  ),
                                                                  child: const Icon(Icons.add, size: 16, color: Colors.white),
                                                                ),
                                                              ),
                                                              const SizedBox(height: 4),
                                                              InkWell(
                                                                onTap: () => setState(() => mapZoom = (mapZoom / 1.25).clamp(0.7, 3.0)),
                                                                child: Container(
                                                                  padding: const EdgeInsets.all(6),
                                                                  decoration: BoxDecoration(
                                                                    color: const Color(0xFF151725),
                                                                    borderRadius: BorderRadius.circular(8),
                                                                    border: Border.all(color: Colors.white12),
                                                                  ),
                                                                  child: const Icon(Icons.remove, size: 16, color: Colors.white),
                                                                ),
                                                              ),
                                                              const SizedBox(height: 4),
                                                              InkWell(
                                                                onTap: () => _initLocationAndFetch(forceRefresh: true),
                                                                child: Container(
                                                                  padding: const EdgeInsets.all(6),
                                                                  decoration: BoxDecoration(
                                                                    color: const Color(0xFF2563EB),
                                                                    borderRadius: BorderRadius.circular(8),
                                                                  ),
                                                                  child: const Icon(Icons.my_location, size: 16, color: Colors.white),
                                                                ),
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                      ],
                                                    ),
                                                  ),
                                                ),
                                              )
                                            else
                                              Expanded(
                                                child: ListView.builder(
                                                  padding: const EdgeInsets.fromLTRB(12, 10, 12, 16),
                                                  itemCount: visible.length,
                                                  itemBuilder: (context, index) {
                                                    final b = visible[index];
                                                    final String fType = (b['facilityType'] ?? 'Hospital').toString();
                                                    final bool isBank = fType == 'BloodBank';
                                                    final bool isCentre = fType == 'DonationCentre';
                                                    final Color typeColor = isBank
                                                        ? const Color(0xFFDC2626)
                                                        : (isCentre ? const Color(0xFF10B981) : const Color(0xFF2563EB));
                                                    final String typeLabel = isBank
                                                        ? 'Blood Bank'
                                                        : (isCentre ? 'Donation Centre' : 'Hospital');
                                                    final IconData typeIcon = isBank
                                                        ? Icons.water_drop
                                                        : (isCentre ? Icons.volunteer_activism : Icons.local_hospital);
                                                    final Map<String, int> stock = Map<String, int>.from(b['stock'] as Map);
                                                    final String phone = (b['phone'] ?? '').toString().trim();
                                                    final String hours = (b['openingHours'] ?? '').toString().trim();
                                                    final String address = (b['address'] ?? '').toString().trim();
                                                    final bool isSelected = selectedFacility?['id'] == b['id'];
                                                    final availability = _evaluateAvailability(b);
                                                    final bool availVerified = availability['verified'] == true;
                                                    final Color availColor = availability['color'] as Color;
                                                    final int? availUnits = availability['units'] as int?;
                                                    final String availUpdated = (availability['updatedText'] ?? '').toString();

                                                    return Card(
                                                      key: ValueKey(b['id'] ?? index),
                                                      color: const Color(0xFF1C2032),
                                                      elevation: isSelected ? 4.0 : 1.5,
                                                      margin: const EdgeInsets.only(bottom: 12),
                                                      shape: RoundedRectangleBorder(
                                                        borderRadius: BorderRadius.circular(14),
                                                        side: BorderSide(
                                                          width: isSelected ? 1.8 : 1.0,
                                                          color: isSelected
                                                              ? const Color(0xFF2563EB)
                                                              : typeColor.withOpacity(0.28),
                                                        ),
                                                      ),
                                                      child: InkWell(
                                                        borderRadius: BorderRadius.circular(14),
                                                        onTap: () => _showFacilitySheet(b),
                                                        child: Padding(
                                                          padding: const EdgeInsets.all(14),
                                                          child: Column(
                                                            crossAxisAlignment: CrossAxisAlignment.start,
                                                            children: [
                                                              Row(
                                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                                children: [
                                                                  Container(
                                                                    padding: const EdgeInsets.all(9),
                                                                    decoration: BoxDecoration(
                                                                      color: typeColor.withOpacity(0.16),
                                                                      borderRadius: BorderRadius.circular(10),
                                                                    ),
                                                                    child: Icon(
                                                                      typeIcon,
                                                                      color: typeColor,
                                                                      size: 20,
                                                                    ),
                                                                  ),
                                                                  const SizedBox(width: 10),
                                                                  Expanded(
                                                                    child: Column(
                                                                      crossAxisAlignment: CrossAxisAlignment.start,
                                                                      children: [
                                                                        Text(
                                                                          b['name'].toString(),
                                                                          maxLines: 2,
                                                                          overflow: TextOverflow.ellipsis,
                                                                          style: const TextStyle(
                                                                            fontSize: 15,
                                                                            fontWeight: FontWeight.bold,
                                                                            color: Colors.white,
                                                                          ),
                                                                        ),
                                                                        const SizedBox(height: 4),
                                                                        Wrap(
                                                                          spacing: 8,
                                                                          runSpacing: 4,
                                                                          crossAxisAlignment: WrapCrossAlignment.center,
                                                                          children: [
                                                                            Container(
                                                                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                                                              decoration: BoxDecoration(
                                                                                color: typeColor.withOpacity(0.18),
                                                                                borderRadius: BorderRadius.circular(5),
                                                                              ),
                                                                              child: Text(
                                                                                typeLabel,
                                                                                style: TextStyle(
                                                                                  color: isBank
                                                                                      ? const Color(0xFFFCA5A5)
                                                                                      : (isCentre ? const Color(0xFF6EE7B7) : const Color(0xFF93C5FD)),
                                                                                  fontSize: 10,
                                                                                  fontWeight: FontWeight.bold,
                                                                                ),
                                                                              ),
                                                                            ),
                                                                            Text(
                                                                              '${b['distance']} km away',
                                                                              style: const TextStyle(
                                                                                fontSize: 11,
                                                                                color: Color(0xFFCBD5E1),
                                                                                fontWeight: FontWeight.w600,
                                                                              ),
                                                                            ),
                                                                          ],
                                                                        ),
                                                                      ],
                                                                    ),
                                                                  ),
                                                                ],
                                                              ),
                                                              const SizedBox(height: 10),
                                                              Text(
                                                                '📍 ${address.isNotEmpty ? address : 'Address not listed in directory'}',
                                                                style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1), height: 1.3),
                                                              ),
                                                              const SizedBox(height: 4),
                                                              Text(
                                                                phone.isNotEmpty
                                                                    ? '📞 $phone'
                                                                    : '📞 Phone number not available',
                                                                style: TextStyle(
                                                                  fontSize: 12,
                                                                  fontWeight: phone.isNotEmpty ? FontWeight.w600 : FontWeight.normal,
                                                                  color: phone.isNotEmpty
                                                                      ? const Color(0xFF10B981)
                                                                      : const Color(0xFF94A3B8),
                                                                ),
                                                              ),
                                                              if (hours.isNotEmpty)
                                                                Padding(
                                                                  padding: const EdgeInsets.only(top: 4),
                                                                  child: Text(
                                                                    '🕒 $hours',
                                                                    style: const TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
                                                                  ),
                                                                ),
                                                              if (activeMode == 'Availability') ...[
                                                                const SizedBox(height: 10),
                                                                Container(
                                                                  width: double.infinity,
                                                                  padding: const EdgeInsets.all(10),
                                                                  decoration: BoxDecoration(
                                                                    color: const Color(0xFF151725),
                                                                    borderRadius: BorderRadius.circular(10),
                                                                    border: Border.all(color: Colors.white10),
                                                                  ),
                                                                  child: !availVerified
                                                                      ? const Text(
                                                                          'Availability not verified',
                                                                          style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
                                                                        )
                                                                      : Column(
                                                                          crossAxisAlignment: CrossAxisAlignment.start,
                                                                          children: [
                                                                            Row(
                                                                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                                                              children: [
                                                                                Text(
                                                                                  '${availability['label']} • ${availUnits ?? 0} unit(s)',
                                                                                  style: TextStyle(
                                                                                    fontSize: 12,
                                                                                    fontWeight: FontWeight.bold,
                                                                                    color: availColor,
                                                                                  ),
                                                                                ),
                                                                                if (availUpdated.isNotEmpty)
                                                                                  Text(
                                                                                    availUpdated,
                                                                                    style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8)),
                                                                                  ),
                                                                              ],
                                                                            ),
                                                                            const SizedBox(height: 6),
                                                                            Wrap(
                                                                              spacing: 6,
                                                                              runSpacing: 6,
                                                                              children: stock.entries
                                                                                  .map(
                                                                                    (e) => Container(
                                                                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                                                                      decoration: BoxDecoration(
                                                                                        color: selectedBloodGroup == e.key
                                                                                            ? const Color(0xFF10B981).withOpacity(0.22)
                                                                                            : const Color(0xFF1C2032),
                                                                                        borderRadius: BorderRadius.circular(6),
                                                                                        border: Border.all(color: Colors.white10),
                                                                                      ),
                                                                                      child: Text(
                                                                                        '${e.key}: ${e.value}',
                                                                                        style: const TextStyle(fontSize: 11, color: Colors.white),
                                                                                      ),
                                                                                    ),
                                                                                  )
                                                                                  .toList(),
                                                                            ),
                                                                          ],
                                                                        ),
                                                                ),
                                                              ],
                                                              const SizedBox(height: 12),
                                                              Row(
                                                                children: [
                                                                  Expanded(
                                                                    child: ElevatedButton.icon(
                                                                      style: ElevatedButton.styleFrom(
                                                                        backgroundColor: const Color(0xFF2563EB),
                                                                        foregroundColor: Colors.white,
                                                                        disabledBackgroundColor: const Color(0xFF2A314A),
                                                                        disabledForegroundColor: Colors.white38,
                                                                      ),
                                                                      onPressed: phone.isNotEmpty
                                                                          ? () => _launchPhone(phone, b['name'].toString())
                                                                          : null,
                                                                      icon: const Icon(Icons.phone, size: 15),
                                                                      label: const Text('Call'),
                                                                    ),
                                                                  ),
                                                                  const SizedBox(width: 8),
                                                                  Expanded(
                                                                    child: ElevatedButton.icon(
                                                                      style: ElevatedButton.styleFrom(
                                                                        backgroundColor: const Color(0xFF10B981),
                                                                        foregroundColor: Colors.white,
                                                                      ),
                                                                      onPressed: () => _launchDirections(b),
                                                                      icon: const Icon(Icons.directions, size: 15),
                                                                      label: const Text('Get Directions'),
                                                                    ),
                                                                  ),
                                                                  const SizedBox(width: 4),
                                                                  IconButton(
                                                                    tooltip: 'Route Preview & Eta',
                                                                    onPressed: () => _selectFacilityForRoute(b),
                                                                    icon: const Icon(Icons.route, size: 20, color: Color(0xFF93C5FD)),
                                                                  ),
                                                                ],
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                      ),
                                                    );
                                                  },
                                                ),
                                              ),
                                          ],
                                        ),
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class NearbyFacilitiesMapPainter extends CustomPainter {
  final double userLat;
  final double userLon;
  final List<Map<String, dynamic>> facilities;
  final String? selectedFacilityId;
  final List<List<double>> routePolyline;
  final double zoomLevel;

  NearbyFacilitiesMapPainter({
    required this.userLat,
    required this.userLon,
    required this.facilities,
    this.selectedFacilityId,
    this.routePolyline = const [],
    this.zoomLevel = 1.0,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final maxR = (size.width * 0.42) * zoomLevel;

    final gridPaint = Paint()
      ..color = const Color(0xFF2A314A)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.0;

    for (double r = maxR / 3; r <= maxR; r += maxR / 3) {
      canvas.drawCircle(center, r, gridPaint);
    }
    canvas.drawLine(Offset(center.dx - maxR, center.dy), Offset(center.dx + maxR, center.dy), gridPaint);
    canvas.drawLine(Offset(center.dx, center.dy - maxR), Offset(center.dx, center.dy + maxR), gridPaint);

    final List<_LiveMapMarker> markers = [
      _LiveMapMarker(
        keyId: 'user:self',
        kind: _LiveMarkerKind.requester,
        lat: userLat,
        lon: userLon,
        label: 'You (${userLat.toStringAsFixed(3)}, ${userLon.toStringAsFixed(3)})',
      ),
    ];

    final Map<String, String> typeByKey = {'user:self': 'User'};
    for (int i = 0; i < facilities.length && i < 20; i++) {
      final f = facilities[i];
      final double? lat = f['lat'] as double?;
      final double? lon = f['lon'] as double?;
      if (lat == null || lon == null) continue;
      final key = 'fac:${f['id'] ?? i}';
      final fType = (f['facilityType'] ?? 'Hospital').toString();
      typeByKey[key] = fType == 'BloodBank'
          ? 'BloodBank'
          : (fType == 'DonationCentre' ? 'DonationCentre' : 'Hospital');
      markers.add(
        _LiveMapMarker(
          keyId: key,
          kind: _LiveMarkerKind.hospital,
          lat: lat,
          lon: lon,
          label: '${f['name']} (${f['distance']}km)',
        ),
      );
    }

    double minLat = markers.first.lat;
    double maxLat = markers.first.lat;
    double minLon = markers.first.lon;
    double maxLon = markers.first.lon;
    for (final m in markers) {
      if (m.lat < minLat) minLat = m.lat;
      if (m.lat > maxLat) maxLat = m.lat;
      if (m.lon < minLon) minLon = m.lon;
      if (m.lon > maxLon) maxLon = m.lon;
    }
    for (final pt in routePolyline) {
      if (pt.length >= 2) {
        if (pt[0] < minLat) minLat = pt[0];
        if (pt[0] > maxLat) maxLat = pt[0];
        if (pt[1] < minLon) minLon = pt[1];
        if (pt[1] > maxLon) maxLon = pt[1];
      }
    }

    final double midLat = (minLat + maxLat) / 2;
    final double midLon = (minLon + maxLon) / 2;
    final double spanLat = (maxLat - minLat).abs().clamp(0.012, 4.0);
    final double spanLon = (maxLon - minLon).abs().clamp(0.012, 4.0);
    final double scaleX = ((size.width * 0.62) / spanLon) * zoomLevel;
    final double scaleY = ((size.height * 0.56) / spanLat) * zoomLevel;
    final double scale = math.min(scaleX, scaleY);

    Offset toCanvas(double lat, double lon) {
      final double rawX = center.dx + (lon - midLon) * scale;
      final double rawY = center.dy - (lat - midLat) * scale;
      return Offset(
        rawX.clamp(16.0, math.max(16.0, size.width - 16.0)),
        rawY.clamp(16.0, math.max(16.0, size.height - 16.0)),
      );
    }

    if (routePolyline.length >= 2) {
      final path = Path();
      final firstPt = toCanvas(routePolyline.first[0], routePolyline.first[1]);
      path.moveTo(firstPt.dx, firstPt.dy);
      for (int i = 1; i < routePolyline.length; i++) {
        final p = toCanvas(routePolyline[i][0], routePolyline[i][1]);
        path.lineTo(p.dx, p.dy);
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = const Color(0xFF10B981)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3.2
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }

    final Map<String, Offset> projected = {};
    for (final m in markers) {
      Offset candidate = Offset(
        (center.dx + (m.lon - midLon) * scale).clamp(22.0, math.max(22.0, size.width - 70.0)),
        (center.dy - (m.lat - midLat) * scale).clamp(20.0, math.max(20.0, size.height - 20.0)),
      );
      for (final existing in projected.values) {
        if ((existing - candidate).distance < 15.0) {
          candidate = Offset(
            (candidate.dx + 16.0).clamp(22.0, math.max(22.0, size.width - 70.0)),
            (candidate.dy - 12.0).clamp(20.0, math.max(20.0, size.height - 20.0)),
          );
        }
      }
      projected[m.keyId] = candidate;
    }

    final List<Rect> occupiedLabelRects = [];
    void paintNonOverlappingLabel(TextPainter tp, Offset anchor, {bool force = false}) {
      final List<Offset> candidates = [
        Offset(anchor.dx + 11, anchor.dy - tp.height / 2),
        Offset(anchor.dx - tp.width - 11, anchor.dy - tp.height / 2),
        Offset(anchor.dx - tp.width / 2, anchor.dy + 11),
        Offset(anchor.dx - tp.width / 2, anchor.dy - tp.height - 11),
      ];
      Offset? chosen;
      for (final rawOffset in candidates) {
        final double clampedX = rawOffset.dx.clamp(4.0, math.max(4.0, size.width - tp.width - 6.0));
        final double clampedY = rawOffset.dy.clamp(4.0, math.max(4.0, size.height - tp.height - 4.0));
        final Rect box = Rect.fromLTWH(clampedX - 3, clampedY - 2, tp.width + 6, tp.height + 4);
        final bool overlaps = occupiedLabelRects.any((r) => r.overlaps(box));
        if (!overlaps) {
          chosen = Offset(clampedX, clampedY);
          occupiedLabelRects.add(box);
          break;
        }
      }
      if (chosen == null && force) {
        final double clampedX = candidates.first.dx.clamp(4.0, math.max(4.0, size.width - tp.width - 6.0));
        final double clampedY = candidates.first.dy.clamp(4.0, math.max(4.0, size.height - tp.height - 4.0));
        chosen = Offset(clampedX, clampedY);
        occupiedLabelRects.add(Rect.fromLTWH(clampedX - 3, clampedY - 2, tp.width + 6, tp.height + 4));
      }
      if (chosen != null) {
        final bgRect = RRect.fromRectAndRadius(
          Rect.fromLTWH(chosen.dx - 3, chosen.dy - 1.5, tp.width + 6, tp.height + 3),
          const Radius.circular(4),
        );
        canvas.drawRRect(bgRect, Paint()..color = const Color(0xE6151725));
        tp.paint(canvas, chosen);
      }
    }

    for (final m in markers) {
      final pos = projected[m.keyId];
      if (pos == null) continue;
      final markerType = typeByKey[m.keyId];
      final bool isSelected = selectedFacilityId != null && m.keyId == 'fac:$selectedFacilityId';
      if (isSelected) {
        canvas.drawCircle(
          pos,
          15,
          Paint()
            ..color = const Color(0xFF38BDF8)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.0,
        );
      }
      if (markerType == 'User') {
        canvas.drawCircle(pos, 11, Paint()..color = const Color(0xFF38BDF8).withOpacity(0.25));
        canvas.drawCircle(pos, 7, Paint()..color = const Color(0xFF2563EB));
        canvas.drawCircle(
          pos,
          7,
          Paint()
            ..color = Colors.white
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.6,
        );
        final tp = TextPainter(
          text: TextSpan(
            text: m.label,
            style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 10, fontWeight: FontWeight.bold),
          ),
          maxLines: 1,
          ellipsis: '...',
          textDirection: TextDirection.ltr,
        )..layout(maxWidth: 120);
        paintNonOverlappingLabel(tp, pos, force: true);
      } else if (markerType == 'BloodBank') {
        canvas.drawCircle(pos, 11, Paint()..color = const Color(0xFFDC2626).withOpacity(0.25));
        canvas.drawCircle(pos, 8, Paint()..color = const Color(0xFFDC2626));
        final bTp = TextPainter(
          text: const TextSpan(
            text: 'B',
            style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        bTp.paint(canvas, Offset(pos.dx - bTp.width / 2, pos.dy - bTp.height / 2));

        final tp = TextPainter(
          text: TextSpan(
            text: m.label,
            style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 9, fontWeight: FontWeight.bold),
          ),
          maxLines: 1,
          ellipsis: '...',
          textDirection: TextDirection.ltr,
        )..layout(maxWidth: 115);
        paintNonOverlappingLabel(tp, pos, force: isSelected);
      } else if (markerType == 'DonationCentre') {
        canvas.drawCircle(pos, 11, Paint()..color = const Color(0xFF10B981).withOpacity(0.25));
        canvas.drawCircle(pos, 8, Paint()..color = const Color(0xFF10B981));
        final dTp = TextPainter(
          text: const TextSpan(
            text: 'D',
            style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        dTp.paint(canvas, Offset(pos.dx - dTp.width / 2, pos.dy - dTp.height / 2));

        final tp = TextPainter(
          text: TextSpan(
            text: m.label,
            style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 9, fontWeight: FontWeight.bold),
          ),
          maxLines: 1,
          ellipsis: '...',
          textDirection: TextDirection.ltr,
        )..layout(maxWidth: 115);
        paintNonOverlappingLabel(tp, pos, force: isSelected);
      } else {
        canvas.drawCircle(pos, 11, Paint()..color = const Color(0xFF2563EB).withOpacity(0.25));
        final rect = RRect.fromRectAndRadius(
          Rect.fromCenter(center: pos, width: 15, height: 15),
          const Radius.circular(3),
        );
        canvas.drawRRect(rect, Paint()..color = const Color(0xFF2563EB));
        final hTp = TextPainter(
          text: const TextSpan(
            text: 'H',
            style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        hTp.paint(canvas, Offset(pos.dx - hTp.width / 2, pos.dy - hTp.height / 2));

        final tp = TextPainter(
          text: TextSpan(
            text: m.label,
            style: const TextStyle(color: Colors.white70, fontSize: 9, fontWeight: FontWeight.w600),
          ),
          maxLines: 1,
          ellipsis: '...',
          textDirection: TextDirection.ltr,
        )..layout(maxWidth: 115);
        paintNonOverlappingLabel(tp, pos, force: isSelected);
      }
    }
  }

  @override
  bool shouldRepaint(covariant NearbyFacilitiesMapPainter oldDelegate) => true;
}

// 10. Edit Profile Screen
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  static const List<String> _validBloodGroups = [
    'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'
  ];

  final nameController = TextEditingController();
  final phoneController = TextEditingController();
  final addressController = TextEditingController();
  final photoController = TextEditingController();
  final latController = TextEditingController();
  final lonController = TextEditingController();
  String selectedBlood = 'O+';
  String selectedRole = 'DONOR';
  bool isAvailable = true;
  bool isSaving = false;
  bool isFetchingGps = false;
  bool _hasEditedFields = false;
  String? _lastLoadedUserSignature;

  void _populateFromUser(AuthProvider auth, Map<String, dynamic> u) {
    nameController.text = (u['name'] ?? '').toString();
    phoneController.text = (u['phone'] ?? '').toString();
    addressController.text = (u['address'] ?? '').toString();
    photoController.text = (u['profilePhoto'] ?? '').toString();

    final rawBlood = (u['bloodGroup'] ?? '').toString().trim();
    selectedBlood = _validBloodGroups.contains(rawBlood) ? rawBlood : 'O+';

    final rawRole = (u['role'] ?? 'REQUEST_BLOOD_USER').toString().trim().toUpperCase();
    selectedRole = (rawRole == 'DONOR' || rawRole == 'BLOOD DONOR')
        ? 'DONOR'
        : 'REQUEST_BLOOD_USER';

    isAvailable = u['isAvailable'] == true;

    double? lat;
    double? lon;
    final loc = u['location'];
    if (loc is Map) {
      final coords = loc['coordinates'];
      if (coords is List && coords.length == 2) {
        final parsedLon = coords[0] is num ? (coords[0] as num).toDouble() : double.tryParse(coords[0].toString());
        final parsedLat = coords[1] is num ? (coords[1] as num).toDouble() : double.tryParse(coords[1].toString());
        if (parsedLat != null && parsedLon != null && (parsedLat != 0.0 || parsedLon != 0.0)) {
          lat = parsedLat;
          lon = parsedLon;
        }
      }
    }
    lat ??= auth.userLat;
    lon ??= auth.userLon;

    latController.text = lat.toString();
    lonController.text = lon.toString();
  }

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final u = auth.user;
    if (u != null) {
      _populateFromUser(auth, u);
      _lastLoadedUserSignature = jsonEncode(u);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final auth = Provider.of<AuthProvider>(context);
    final u = auth.user;
    if (u != null && !_hasEditedFields && !isSaving) {
      final sig = jsonEncode(u);
      if (sig != _lastLoadedUserSignature) {
        _populateFromUser(auth, u);
        _lastLoadedUserSignature = sig;
      }
    }
  }

  @override
  void dispose() {
    nameController.dispose();
    phoneController.dispose();
    addressController.dispose();
    photoController.dispose();
    latController.dispose();
    lonController.dispose();
    super.dispose();
  }

  void _showStatusSnackBar(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message, style: const TextStyle(color: Colors.white)),
          backgroundColor: isError ? const Color(0xFFD32F2F) : const Color(0xFF16A34A),
          behavior: SnackBarBehavior.floating,
        ),
      );
  }

  Future<void> saveProfile() async {
    if (isSaving) return;

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final u = auth.user;

    final existingName = (u?['name'] ?? '').toString().trim();
    final existingPhone = (u?['phone'] ?? '').toString().trim();
    final existingAddress = (u?['address'] ?? '').toString().trim();

    final trimmedName = nameController.text.trim();
    final trimmedPhone = phoneController.text.trim();
    final trimmedAddress = addressController.text.trim();

    final nameVal = trimmedName.isNotEmpty ? trimmedName : existingName;
    final phoneVal = trimmedPhone.isNotEmpty ? trimmedPhone : existingPhone;
    final addressVal = trimmedAddress.isNotEmpty ? trimmedAddress : existingAddress;

    if (nameVal.isEmpty) {
      _showStatusSnackBar(
        'Unable to update profile. Please try again. (Name cannot be empty)',
        isError: true,
      );
      return;
    }

    if (phoneVal.length < 7 || phoneVal.length > 20) {
      _showStatusSnackBar(
        'Unable to update profile. Please try again. (Please enter a valid phone number)',
        isError: true,
      );
      return;
    }

    final rawLatText = latController.text.trim();
    final rawLonText = lonController.text.trim();
    double? latVal;
    double? lonVal;

    if (rawLatText.isEmpty && rawLonText.isEmpty) {
      latVal = auth.userLat;
      lonVal = auth.userLon;
    } else {
      latVal = double.tryParse(rawLatText);
      lonVal = double.tryParse(rawLonText);
      if (latVal == null ||
          lonVal == null ||
          !latVal.isFinite ||
          !lonVal.isFinite ||
          latVal < -90 ||
          latVal > 90 ||
          lonVal < -180 ||
          lonVal > 180) {
        _showStatusSnackBar(
          'Unable to update profile. Please try again. (Invalid GPS latitude or longitude)',
          isError: true,
        );
        return;
      }
    }

    final String userId = (u?['id'] ?? u?['_id'] ?? '').toString();

    final body = <String, dynamic>{
      if (userId.isNotEmpty) 'userId': userId,
      'name': nameVal,
      'phone': phoneVal,
      'role': selectedRole,
      'bloodGroup': selectedBlood,
      'profilePhoto': photoController.text.trim(),
      'isAvailable': selectedRole == 'DONOR' ? isAvailable : false,
      'coordinates': [lonVal, latVal],
    };
    if (addressVal.isNotEmpty) {
      body['address'] = addressVal;
    }

    setState(() => isSaving = true);
    try {
      final result = await auth.updateUserProfileWithResult(body);
      if (!mounted) return;

      if (result['success'] == true) {
        auth.updateGpsLocation(
          latVal,
          lonVal,
          addressVal.isNotEmpty ? addressVal : auth.userAddress,
        );
        if (auth.user != null) {
          _populateFromUser(auth, auth.user!);
          _lastLoadedUserSignature = jsonEncode(auth.user);
        }
        _hasEditedFields = false;
        _showStatusSnackBar('Profile updated successfully.');
      } else {
        final backendError = (result['message'] ?? '').toString().trim();
        final fullMessage = backendError.isNotEmpty
            ? 'Unable to update profile. Please try again. ($backendError)'
            : 'Unable to update profile. Please try again.';
        _showStatusSnackBar(fullMessage, isError: true);
      }
    } finally {
      if (mounted) {
        setState(() => isSaving = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);

    return Scaffold(
      appBar: AppBar(title: const Text('👤 Edit Profile')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            // User Header Card
            Card(
              color: const Color(0xFF1E293B),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 30,
                      backgroundColor: const Color(0xFFFF3E3E),
                      backgroundImage: photoController.text.trim().startsWith('http')
                          ? NetworkImage(photoController.text.trim())
                          : null,
                      child: photoController.text.trim().startsWith('http')
                          ? null
                          : Text(
                              selectedBlood,
                              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: Colors.white),
                            ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            auth.user?['name'] ?? 'LifeLink Member',
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${auth.user?['email'] ?? ''} • ${auth.roleLabel}',
                            style: const TextStyle(color: Colors.grey, fontSize: 12),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            auth.isDonor ? 'Role: Blood Donor' : 'Role: Request Blood User',
                            style: const TextStyle(color: Color(0xFF00D2FF), fontSize: 12, fontWeight: FontWeight.w600),
                          ),
                        ],
                      ),
                    )
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Form Fields Card
            Card(
              color: const Color(0xFF121620),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Column(
                  children: [
                    TextFormField(
                      key: ValueKey(auth.user?['email'] ?? 'email'),
                      initialValue: (auth.user?['email'] ?? '').toString(),
                      readOnly: true,
                      decoration: const InputDecoration(labelText: 'Email Address'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: nameController,
                      onChanged: (_) => _hasEditedFields = true,
                      decoration: const InputDecoration(labelText: 'Full Name'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: photoController,
                      onChanged: (_) {
                        _hasEditedFields = true;
                        setState(() {});
                      },
                      decoration: const InputDecoration(
                        labelText: 'Profile Photo URL (Optional)',
                        hintText: 'https://example.com/photo.jpg',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: phoneController,
                      keyboardType: TextInputType.phone,
                      onChanged: (_) => _hasEditedFields = true,
                      decoration: const InputDecoration(labelText: 'Phone Number'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: addressController,
                      onChanged: (_) => _hasEditedFields = true,
                      decoration: const InputDecoration(labelText: 'Address'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: selectedBlood,
                      decoration: const InputDecoration(labelText: 'Blood Group'),
                      items: _validBloodGroups
                          .map((bg) => DropdownMenuItem(value: bg, child: Text(bg)))
                          .toList(),
                      onChanged: isSaving
                          ? null
                          : (val) {
                              if (val != null) {
                                setState(() {
                                  selectedBlood = val;
                                  _hasEditedFields = true;
                                });
                              }
                            },
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: selectedRole,
                      decoration: const InputDecoration(
                        labelText: 'Account Role',
                        helperText: 'Select either Request Blood User or Blood Donor.',
                      ),
                      items: const [
                        DropdownMenuItem(value: 'REQUEST_BLOOD_USER', child: Text('Request Blood User')),
                        DropdownMenuItem(value: 'DONOR', child: Text('Blood Donor')),
                      ],
                      onChanged: isSaving
                          ? null
                          : (val) {
                              if (val != null) {
                                setState(() {
                                  selectedRole = val;
                                  _hasEditedFields = true;
                                });
                              }
                            },
                    ),
                    if (selectedRole == 'DONOR') ...[
                      const SizedBox(height: 16),
                      SwitchListTile(
                        title: const Text('Available for Emergency Donation'),
                        subtitle: const Text('Allow AI matching for nearby requests', style: TextStyle(fontSize: 11)),
                        value: isAvailable,
                        activeColor: Colors.greenAccent,
                        onChanged: isSaving
                            ? null
                            : (val) => setState(() {
                                  isAvailable = val;
                                  _hasEditedFields = true;
                                }),
                      ),
                    ],
                    const Divider(height: 24),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('📍 GPS Location Fix', style: TextStyle(fontWeight: FontWeight.bold, color: Colors.cyanAccent)),
                        TextButton(
                          onPressed: (isSaving || isFetchingGps)
                              ? null
                              : () async {
                                  setState(() => isFetchingGps = true);
                                  try {
                                    final coords = await auth.fetchRealGpsFix(
                                      context,
                                      showSnackBar: false,
                                      saveToProfile: true,
                                      resolveAddress: true,
                                    );
                                    if (!mounted || coords == null) {
                                      if (mounted && coords == null) {
                                        _showStatusSnackBar(
                                          'Unable to fetch live GPS. Allow Location permission in browser settings or enter coordinates manually.',
                                          isError: true,
                                        );
                                      }
                                      return;
                                    }
                                    final fetchedAddr = (coords['address'] ?? '').toString().trim();
                                    setState(() {
                                      latController.text = coords['lat'].toString();
                                      lonController.text = coords['lon'].toString();
                                      if (fetchedAddr.isNotEmpty) {
                                        addressController.text = fetchedAddr;
                                      }
                                      _hasEditedFields = true;
                                    });
                                    final bool wasSaved = coords['saved'] == true;
                                    final summary = fetchedAddr.isNotEmpty
                                        ? fetchedAddr
                                        : '${(coords['lat'] as num).toStringAsFixed(4)}, ${(coords['lon'] as num).toStringAsFixed(4)}';
                                    _showStatusSnackBar(
                                      wasSaved
                                          ? '🎯 Live location updated & saved: $summary'
                                          : 'Live GPS updated ($summary). Click SAVE PROFILE to persist.',
                                    );
                                  } finally {
                                    if (mounted) setState(() => isFetchingGps = false);
                                  }
                                },
                          child: isFetchingGps
                              ? const Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    SizedBox(
                                      width: 12,
                                      height: 12,
                                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.cyanAccent),
                                    ),
                                    SizedBox(width: 6),
                                    Text('Fetching...'),
                                  ],
                                )
                              : const Text('Fetch GPS'),
                        )
                      ],
                    ),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: latController,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                            onChanged: (_) => _hasEditedFields = true,
                            decoration: const InputDecoration(labelText: 'Latitude'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: TextField(
                            controller: lonController,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                            onChanged: (_) => _hasEditedFields = true,
                            decoration: const InputDecoration(labelText: 'Longitude'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 24),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFFFF3E3E),
                        foregroundColor: Colors.white,
                        disabledBackgroundColor: const Color(0xFFFF3E3E).withOpacity(0.6),
                        disabledForegroundColor: Colors.white,
                        minimumSize: const Size.fromHeight(48),
                      ),
                      onPressed: isSaving ? null : saveProfile,
                      child: isSaving
                          ? const Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.2,
                                    color: Colors.white,
                                  ),
                                ),
                                SizedBox(width: 10),
                                Text(
                                  'SAVING...',
                                  style: TextStyle(fontWeight: FontWeight.bold, color: Colors.white),
                                ),
                              ],
                            )
                          : const Text(
                              'SAVE PROFILE',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                                letterSpacing: 0.8,
                              ),
                            ),
                    )
                  ],
                ),
              ),
            )
          ],
        ),
      ),
    );
  }
}

// ==========================================
// 2. BLOOD REQUEST FORM SCREEN
// ==========================================
class BloodRequestFormScreen extends StatefulWidget {
  const BloodRequestFormScreen({super.key});

  @override
  State<BloodRequestFormScreen> createState() => _BloodRequestFormScreenState();
}

class _BloodRequestFormScreenState extends State<BloodRequestFormScreen> {
  final _formKey = GlobalKey<FormState>();
  final patientNameController = TextEditingController();
  final hospitalNameController = TextEditingController();
  final unitsController = TextEditingController(text: '2');
  final requiredDateController = TextEditingController();
  final requiredTimeController = TextEditingController();
  final additionalDetailsController = TextEditingController();

  String selectedBloodGroup = 'O+';
  String selectedUrgency = 'Normal';

  bool isLocating = true;
  bool isLocatingHospital = false;
  bool locationPermissionGranted = true;
  bool locationServiceEnabled = true;

  double? userLat;
  double? userLon;
  double? hospLat;
  double? hospLon;
  String readableLocation = '';
  String resolvedHospitalAddress = '';

  bool isSubmitting = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    requiredDateController.text = "${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}";
    requiredTimeController.text = "${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}";
    
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.user != null && auth.user!['name'] != null) {
      patientNameController.text = auth.user!['name'];
    }

    _detectGpsLocation();
  }

  @override
  void dispose() {
    patientNameController.dispose();
    hospitalNameController.dispose();
    unitsController.dispose();
    requiredDateController.dispose();
    requiredTimeController.dispose();
    additionalDetailsController.dispose();
    super.dispose();
  }

  Future<void> _locateHospitalOnForm() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final q = hospitalNameController.text.trim();
    if (q.length < 2 || isLocatingHospital) return;
    setState(() => isLocatingHospital = true);
    final matches = await auth.geocodeHospital(q, biasLat: userLat, biasLon: userLon);
    if (!mounted) return;
    setState(() {
      isLocatingHospital = false;
      if (matches.isNotEmpty) {
        hospLat = (matches.first['lat'] as num).toDouble();
        hospLon = (matches.first['lon'] as num).toDouble();
        resolvedHospitalAddress = (matches.first['name'] ?? q).toString();
      }
    });
  }

  Future<void> _detectGpsLocation({bool forceBrowserGps = false}) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (!forceBrowserGps) {
      userLat = auth.userLat;
      userLon = auth.userLon;
      readableLocation = auth.userAddress;
      setState(() {
        isLocating = kIsWeb;
        locationPermissionGranted = true;
        locationServiceEnabled = true;
      });
      if (!kIsWeb) return;
    } else {
      setState(() => isLocating = true);
    }

    final fix = await getBrowserGpsFix();
    if (!mounted) return;
    if (fix['ok'] == true) {
      final lat = (fix['lat'] as num).toDouble();
      final lon = (fix['lon'] as num).toDouble();
      final resolved = await auth.reverseGeocodeCoords(lat, lon);
      if (!mounted) return;
      final addr = (resolved != null && resolved.isNotEmpty)
          ? resolved
          : ((auth.userAddress.isNotEmpty && !auth.userAddress.contains('Jubilee Hills'))
              ? auth.userAddress
              : 'Live GPS: ${lat.toStringAsFixed(4)}, ${lon.toStringAsFixed(4)}');
      auth.updateGpsLocation(lat, lon, addr);
      setState(() {
        userLat = lat;
        userLon = lon;
        readableLocation = addr;
        isLocating = false;
        locationPermissionGranted = true;
        locationServiceEnabled = true;
      });
    } else {
      setState(() {
        userLat = auth.userLat;
        userLon = auth.userLon;
        readableLocation = auth.userAddress;
        isLocating = false;
        locationPermissionGranted = fix['denied'] != true;
      });
    }
  }

  Future<void> _selectDate() async {
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: DateTime.now(),
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 90)),
    );
    if (picked != null) {
      setState(() {
        requiredDateController.text = "${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}";
      });
    }
  }

  Future<void> _selectTime() async {
    final TimeOfDay? picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.now(),
    );
    if (picked != null) {
      setState(() {
        requiredTimeController.text = "${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}";
      });
    }
  }

  Future<void> _submitRequest() async {
    if (!_formKey.currentState!.validate()) return;
    if (userLat == null || userLon == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to detect your current location. Please try again.')),
      );
      return;
    }

    setState(() => isSubmitting = true);

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final typedHosp = hospitalNameController.text.trim();
    if (hospLat == null && typedHosp.length >= 3) {
      final matches = await auth.geocodeHospital(typedHosp, biasLat: userLat, biasLon: userLon);
      if (matches.isNotEmpty) {
        hospLat = (matches.first['lat'] as num).toDouble();
        hospLon = (matches.first['lon'] as num).toDouble();
        resolvedHospitalAddress = (matches.first['name'] ?? typedHosp).toString();
      }
    }
    if (!mounted) return;

    final double targetHospLat = hospLat ?? userLat!;
    final double targetHospLon = hospLon ?? userLon!;
    final String finalHospitalName = typedHosp.isNotEmpty ? typedHosp : readableLocation;

    final body = {
      'patientName': patientNameController.text.trim(),
      'bloodGroup': selectedBloodGroup,
      'unitsRequired': int.tryParse(unitsController.text) ?? 1,
      'requiredDate': requiredDateController.text.trim(),
      'requiredTime': requiredTimeController.text.trim(),
      'urgency': selectedUrgency,
      'additionalDetails': additionalDetailsController.text.trim(),
      'readableAddress': resolvedHospitalAddress.isNotEmpty ? resolvedHospitalAddress : readableLocation,
      'hospitalName': finalHospitalName,
      if (resolvedHospitalAddress.isNotEmpty) 'hospitalAddress': resolvedHospitalAddress,
      'coordinates': [targetHospLon, targetHospLat],
      if (hospLat != null && hospLon != null) 'hospitalCoordinates': [hospLon, hospLat],
      'requesterLocation': {
        'coordinates': [userLon, userLat],
        'source': 'GPS',
      },
      'requesterLocationConsent': true,
      'contactPhone': auth.user?['phone'] ?? '+91 98765 43210'
    };

    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/requests/create'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode(body),
      ).timeout(const Duration(seconds: 10));

      final data = jsonDecode(res.body);
      if (!mounted) return;

      if (data['success'] == true && data['request'] != null) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => RequestDetailsScreen(request: data['request']),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(data['message'] ?? 'Failed to submit request')),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Connection Error: Unable to submit request. Check server at ${auth.apiBaseUrl}.')),
      );
    } finally {
      if (mounted) setState(() => isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    if (auth.isDonor) {
      return Scaffold(
        backgroundColor: const Color(0xFF0A0C10),
        appBar: AppBar(
          title: const Text('Request Blood'),
          backgroundColor: const Color(0xFF121620),
        ),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24.0),
            child: Text(
              'Blood request creation is available only for Request Blood User accounts.\nSwitch your role in Profile & Settings if you need to request blood.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 14),
            ),
          ),
        ),
      );
    }
    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        title: const Text('Request Blood'),
        backgroundColor: const Color(0xFF121620),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Card(
                    color: const Color(0xFF121620),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                      side: BorderSide(color: const Color(0xFF00D2FF).withOpacity(0.4)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(16.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(Icons.my_location, color: Color(0xFF00D2FF), size: 22),
                              const SizedBox(width: 8),
                              const Text(
                                '📍 Current Location',
                                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                              ),
                              const Spacer(),
                              TextButton.icon(
                                onPressed: isLocating ? null : () => _detectGpsLocation(forceBrowserGps: true),
                                icon: const Icon(Icons.refresh, size: 15, color: Color(0xFF00D2FF)),
                                label: Text(
                                  isLocating ? 'Locating...' : 'Refresh GPS',
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF00D2FF)),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          if (isLocating) ...[
                            const Row(
                              children: [
                                SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF00D2FF))),
                                SizedBox(width: 10),
                                Text('Detecting current GPS location...', style: TextStyle(color: Colors.grey, fontSize: 13)),
                              ],
                            )
                          ] else ...[
                            Text(
                              readableLocation,
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.white),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'GPS: Lat ${userLat?.toStringAsFixed(4)}, Lon ${userLon?.toStringAsFixed(4)}',
                              style: const TextStyle(fontSize: 12, color: Colors.grey),
                            ),
                            const SizedBox(height: 12),
                            Container(
                              height: 110,
                              decoration: BoxDecoration(
                                color: const Color(0xFF1E2430),
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: Colors.white.withOpacity(0.1)),
                              ),
                              child: Center(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(Icons.location_on, color: Color(0xFFFF3E3E), size: 36),
                                    const SizedBox(height: 4),
                                    Text('Google Maps Pin: [${userLat?.toStringAsFixed(4)}, ${userLon?.toStringAsFixed(4)}]', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                                  ],
                                ),
                              ),
                            )
                          ]
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),

                  Card(
                    color: const Color(0xFF121620),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                      side: BorderSide(color: Colors.white.withOpacity(0.08)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(20.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Patient & Blood Details', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: Colors.white)),
                          const SizedBox(height: 16),
                          TextFormField(
                            controller: patientNameController,
                            style: const TextStyle(color: Colors.white),
                            validator: (val) => val == null || val.isEmpty ? 'Please enter patient name' : null,
                            decoration: InputDecoration(
                              labelText: 'Patient Name',
                              prefixIcon: const Icon(Icons.person_outline, color: Colors.grey),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: hospitalNameController,
                            style: const TextStyle(color: Colors.white),
                            onChanged: (_) {
                              if (hospLat != null) {
                                setState(() {
                                  hospLat = null;
                                  hospLon = null;
                                  resolvedHospitalAddress = '';
                                });
                              }
                            },
                            decoration: InputDecoration(
                              labelText: 'Hospital Name / Destination Address',
                              hintText: 'e.g. Apollo Hospital, Chennai',
                              prefixIcon: const Icon(Icons.local_hospital_outlined, color: Colors.grey),
                              suffixIcon: IconButton(
                                tooltip: 'Locate Hospital GPS',
                                icon: isLocatingHospital
                                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                    : const Icon(Icons.search, color: Color(0xFF00D2FF)),
                                onPressed: isLocatingHospital ? null : _locateHospitalOnForm,
                              ),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                          if (hospLat != null && hospLon != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(
                                '🏥 Hospital GPS: ${hospLat!.toStringAsFixed(4)}, ${hospLon!.toStringAsFixed(4)}${resolvedHospitalAddress.isNotEmpty ? ' • ${resolvedHospitalAddress.split(',').take(2).join(', ')}' : ''}',
                                style: const TextStyle(color: Colors.cyanAccent, fontSize: 11),
                              ),
                            ),
                          const SizedBox(height: 14),
                          DropdownButtonFormField<String>(
                            value: selectedBloodGroup,
                            dropdownColor: const Color(0xFF1E2430),
                            style: const TextStyle(color: Colors.white),
                            decoration: InputDecoration(
                              labelText: 'Blood Group Required',
                              prefixIcon: const Icon(Icons.bloodtype_outlined, color: Colors.grey),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            items: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
                                .map((bg) => DropdownMenuItem(value: bg, child: Text(bg)))
                                .toList(),
                            onChanged: (val) => setState(() => selectedBloodGroup = val!),
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: unitsController,
                            keyboardType: TextInputType.number,
                            style: const TextStyle(color: Colors.white),
                            validator: (val) => val == null || val.isEmpty ? 'Please enter units required' : null,
                            decoration: InputDecoration(
                              labelText: 'Units Required',
                              prefixIcon: const Icon(Icons.format_list_numbered, color: Colors.grey),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                          const SizedBox(height: 14),
                          Row(
                            children: [
                              Expanded(
                                child: TextFormField(
                                  controller: requiredDateController,
                                  readOnly: true,
                                  onTap: _selectDate,
                                  style: const TextStyle(color: Colors.white),
                                  decoration: InputDecoration(
                                    labelText: 'Required Date',
                                    prefixIcon: const Icon(Icons.calendar_today, color: Colors.grey),
                                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: TextFormField(
                                  controller: requiredTimeController,
                                  readOnly: true,
                                  onTap: _selectTime,
                                  style: const TextStyle(color: Colors.white),
                                  decoration: InputDecoration(
                                    labelText: 'Required Time',
                                    prefixIcon: const Icon(Icons.access_time, color: Colors.grey),
                                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                          const Text('Urgency Level', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 8),
                          Row(
                            children: ['Critical', 'High', 'Normal'].map((urg) {
                              final isSel = selectedUrgency == urg;
                              final color = urg == 'Critical' ? Colors.red : (urg == 'High' ? Colors.orange : Colors.blue);
                              return Padding(
                                padding: const EdgeInsets.only(right: 10),
                                child: ChoiceChip(
                                  label: Text(urg, style: TextStyle(color: isSel ? Colors.white : Colors.grey, fontWeight: FontWeight.bold)),
                                  selected: isSel,
                                  selectedColor: color,
                                  backgroundColor: const Color(0xFF1E2430),
                                  onSelected: (selected) {
                                    if (selected) setState(() => selectedUrgency = urg);
                                  },
                                ),
                              );
                            }).toList(),
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: additionalDetailsController,
                            maxLines: 3,
                            style: const TextStyle(color: Colors.white),
                            decoration: InputDecoration(
                              labelText: 'Additional Details (Optional)',
                              hintText: 'Add hospital room number, patient status or special notes...',
                              prefixIcon: const Icon(Icons.note_alt_outlined, color: Colors.grey),
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                          const SizedBox(height: 20),
                          SizedBox(
                            height: 50,
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFFFF3E3E),
                                foregroundColor: Colors.white,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                              onPressed: isSubmitting ? null : _submitRequest,
                              child: isSubmitting
                                  ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                                  : const Text('SEND BLOOD REQUEST', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ==========================================
// 6. REQUEST DETAILS SCREEN
// ==========================================
class RequestDetailsScreen extends StatelessWidget {
  final Map<String, dynamic> request;

  const RequestDetailsScreen({super.key, required this.request});

  @override
  Widget build(BuildContext context) {
    final patientName = request['patientName'] ?? 'Emergency Patient';
    final bloodGroup = request['bloodGroup'] ?? 'O+';
    final units = request['unitsRequired'] ?? 1;
    final locationStr = request['readableAddress'] ?? request['hospitalName'] ?? 'Detected GPS Location';
    final reqDate = request['requiredDate'] ?? 'As Soon As Possible';
    final reqTime = request['requiredTime'] ?? 'Immediate';
    final urgency = request['urgency'] ?? 'Normal';
    final status = request['status'] ?? 'Pending';
    final reqId = request['_id'] ?? request['id'] ?? 'REQ-${DateTime.now().millisecondsSinceEpoch}';
    final createdAt = request['createdAt'] != null ? request['createdAt'].toString().split('T').first : 'Just Now';
    final coords = request['hospitalLocation']?['coordinates'] ?? [78.4983, 17.4399];

    return Scaffold(
      backgroundColor: const Color(0xFF0A0C10),
      appBar: AppBar(
        title: const Text('Request Details'),
        backgroundColor: const Color(0xFF121620),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Card(
              color: const Color(0xFF121620),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(20),
                side: BorderSide(color: Colors.white.withOpacity(0.1)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(24.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFF3E3E).withOpacity(0.15),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFFF3E3E)),
                          ),
                          child: Text(
                            'Status: $status',
                            style: const TextStyle(color: Color(0xFFFF3E3E), fontWeight: FontWeight.bold, fontSize: 13),
                          ),
                        ),
                        Text(
                          'ID: ${reqId.toString().substring(0, math.min(10, reqId.toString().length))}',
                          style: const TextStyle(color: Colors.grey, fontSize: 12),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Text(
                      '$bloodGroup • $units unit(s)',
                      style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 6),
                    Text('Patient: $patientName', style: const TextStyle(color: Colors.white70, fontSize: 14)),
                    const SizedBox(height: 4),
                    Text('Hospital / Location: $locationStr', style: const TextStyle(color: Colors.grey, fontSize: 13)),
                    const SizedBox(height: 4),
                    Text('Urgency: $urgency • Required: $reqDate ($reqTime)', style: const TextStyle(color: Colors.cyanAccent, fontSize: 12)),
                    const SizedBox(height: 4),
                    Text('Created: $createdAt', style: const TextStyle(color: Colors.white54, fontSize: 11)),
                    const SizedBox(height: 18),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () async {
                              final double latVal = coords is List && coords.length >= 2 ? (coords[1] as num).toDouble() : 0.0;
                              final double lonVal = coords is List && coords.length >= 2 ? (coords[0] as num).toDouble() : 0.0;
                              if (latVal == 0.0 && lonVal == 0.0) return;
                              final uri = Uri.parse('https://www.google.com/maps/search/?api=1&query=$latVal,$lonVal');
                              if (await canLaunchUrl(uri)) {
                                await launchUrl(uri, mode: LaunchMode.externalApplication);
                              }
                            },
                            icon: const Icon(Icons.map, color: Color(0xFF00D2FF)),
                            label: const Text('Open in Google Maps', style: TextStyle(color: Color(0xFF00D2FF))),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFFF3E3E)),
                        onPressed: () => Navigator.of(context).pop(),
                        child: const Text('Done', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
                    ),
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

// ==========================================
// DONATE BLOOD SCREEN
// ==========================================
class DonateBloodScreen extends StatefulWidget {
  const DonateBloodScreen({super.key});

  @override
  State<DonateBloodScreen> createState() => _DonateBloodScreenState();
}

class _DonateBloodScreenState extends State<DonateBloodScreen> {
  final _formKey = GlobalKey<FormState>();
  final phoneController = TextEditingController();
  final ageController = TextEditingController();
  final weightController = TextEditingController();
  final reportTextController = TextEditingController();

  String selectedBloodGroup = 'O+';
  bool isAvailable = true;
  
  bool isLocating = true;
  bool locationPermissionGranted = true;
  bool locationServiceEnabled = true;
  double? userLat;
  double? userLon;
  String readableLocation = 'Location detected automatically';

  bool isAgeChecked = true;
  bool isWeightChecked = true;
  bool isCooldownChecked = true;
  bool isHealthChecked = true;

  bool isLoading = true;
  bool isSubmitting = false;
  bool isAnalyzingReport = false;
  Map<String, dynamic>? reportAnalysis;

  List<dynamic> donationHistory = [];
  List<dynamic> pendingConfirmations = [];
  List<dynamic> scheduledAppointments = [];
  List<dynamic> issuedCertificates = [];
  int patientConfirmedCount = 0;
  int pendingConfirmationsCount = 0;
  String? lastDonationDate;
  Map<String, dynamic>? eligibilityInfo;
  IO.Socket? _socketRef;

  final List<String> bloodGroups = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

  @override
  void initState() {
    super.initState();
    final auth = Provider.of<AuthProvider>(context, listen: false);
    patientConfirmedCount = int.tryParse((auth.user?['completedDonations'] ?? 0).toString()) ?? 0;
    _socketRef = auth.socket;
    if (_socketRef != null) {
      _socketRef!.on('donation_confirmed', _onConfirmationRealtime);
      _socketRef!.on('patient_confirmation_updated', _onConfirmationRealtime);
      _socketRef!.on('request_status_update', _onConfirmationRealtime);
    }
    _initDataAndLocation();
  }

  void _onConfirmationRealtime(dynamic _) {
    if (!mounted) return;
    _fetchRealDonationHistory();
  }

  @override
  void dispose() {
    _socketRef?.off('donation_confirmed', _onConfirmationRealtime);
    _socketRef?.off('patient_confirmation_updated', _onConfirmationRealtime);
    _socketRef?.off('request_status_update', _onConfirmationRealtime);
    phoneController.dispose();
    ageController.dispose();
    weightController.dispose();
    reportTextController.dispose();
    super.dispose();
  }

  Future<void> _initDataAndLocation() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.user != null) {
      phoneController.text = auth.user!['phone'] ?? '';
      if (auth.user!['bloodGroup'] != null && auth.user!['bloodGroup'].toString().isNotEmpty) {
        selectedBloodGroup = auth.user!['bloodGroup'];
      }
      isAvailable = auth.user!['isAvailable'] ?? true;
      if (auth.user!['age'] != null && auth.user!['age'] > 0) {
        ageController.text = auth.user!['age'].toString();
      }
      if (auth.user!['weight'] != null && auth.user!['weight'] > 0) {
        weightController.text = auth.user!['weight'].toString();
      }
      if (auth.user!['lastDonationDate'] != null) {
        lastDonationDate = auth.user!['lastDonationDate'].toString().split('T')[0];
      }
    }

    _fetchRealDonationHistory();
    _detectGpsLocation();
  }

  Future<void> _detectGpsLocation() async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    userLat = auth.userLat;
    userLon = auth.userLon;
    readableLocation = 'GPS Coordinates: ${userLat!.toStringAsFixed(4)}° N, ${userLon!.toStringAsFixed(4)}° E (${auth.userAddress})';

    if (!kIsWeb) {
      setState(() {
        isLocating = false;
        locationPermissionGranted = true;
        locationServiceEnabled = true;
      });
      return;
    }

    setState(() => isLocating = true);
    final fix = await getBrowserGpsFix();
    if (!mounted) return;
    if (fix['ok'] == true) {
      final lat = (fix['lat'] as num).toDouble();
      final lon = (fix['lon'] as num).toDouble();
      final resolved = await auth.reverseGeocodeCoords(lat, lon);
      if (!mounted) return;
      final addr = (resolved != null && resolved.isNotEmpty) ? resolved : auth.userAddress;
      auth.updateGpsLocation(lat, lon, addr);
      setState(() {
        userLat = lat;
        userLon = lon;
        readableLocation = 'GPS Coordinates: ${lat.toStringAsFixed(4)}° N, ${lon.toStringAsFixed(4)}° E ($addr)';
        isLocating = false;
        locationPermissionGranted = true;
        locationServiceEnabled = true;
      });
      return;
    }

    setState(() {
      isLocating = false;
      locationPermissionGranted = fix['denied'] != true;
      locationServiceEnabled = true;
    });
  }

  void _showEditLocationDialog() {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    final cityController = TextEditingController(text: auth.userAddress);
    final latController = TextEditingController(text: (userLat ?? 13.0895).toString());
    final lonController = TextEditingController(text: (userLon ?? 80.2739).toString());

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF121620),
        title: const Text('Set / Edit Live Location', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: cityController,
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'City / Area Name',
                labelStyle: TextStyle(color: Colors.grey),
                enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Color(0xFF00D2FF))),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: latController,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'Latitude',
                labelStyle: TextStyle(color: Colors.grey),
                enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Color(0xFF00D2FF))),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: lonController,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'Longitude',
                labelStyle: TextStyle(color: Colors.grey),
                enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Color(0xFF00D2FF))),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel', style: TextStyle(color: Colors.grey)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D2FF), foregroundColor: Colors.black),
            onPressed: () {
              final newLat = double.tryParse(latController.text) ?? 13.0895;
              final newLon = double.tryParse(lonController.text) ?? 80.2739;
              final newAddr = cityController.text.trim().isNotEmpty ? cityController.text.trim() : 'Custom Location';
              
              setState(() {
                userLat = newLat;
                userLon = newLon;
                readableLocation = 'GPS Coordinates: ${newLat.toStringAsFixed(4)}° N, ${newLon.toStringAsFixed(4)}° E ($newAddr)';
              });
              auth.updateGpsLocation(newLat, newLon, newAddr);
              Navigator.pop(ctx);
            },
            child: const Text('Save Location', style: TextStyle(fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );
  }

  String? uploadedFileName;
  String? uploadedFileSize;
  String? uploadedMimeType;
  String? uploadedBase64;
  bool isFileAttached = false;

  Future<void> _pickReportFile() async {
    final picked = await pickLocalReportFile();
    if (!mounted || picked == null) return;
    if (picked['error'] != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(picked['error'].toString()), backgroundColor: const Color(0xFFDC2626)),
      );
      return;
    }
    setState(() {
      uploadedFileName = (picked['name'] ?? 'Lab_Report').toString();
      uploadedFileSize = (picked['sizeLabel'] ?? '').toString();
      uploadedMimeType = (picked['mimeType'] ?? '').toString();
      uploadedBase64 = (picked['fileBase64'] ?? '').toString();
      isFileAttached = true;
      final txt = (picked['text'] ?? '').toString().trim();
      if (txt.isNotEmpty) {
        reportTextController.text = txt;
      }
    });
    if (picked['binaryNotice'] == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Attached "${picked['name']}". For unreadable files, enter or paste your lab report values below.',
          ),
          backgroundColor: const Color(0xFF475569),
          duration: const Duration(seconds: 4),
        ),
      );
    }
  }

  Future<void> _analyzeBloodReport() async {
    final text = reportTextController.text.trim();
    final hasFile = uploadedBase64 != null && uploadedBase64!.isNotEmpty;
    if (text.isEmpty && !hasFile) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please upload a PDF/JPG/JPEG/PNG report or enter your real lab report metrics first.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    setState(() => isAnalyzingReport = true);
    final auth = Provider.of<AuthProvider>(context, listen: false);

    try {
      final res = await http.post(
        Uri.parse('${auth.apiBaseUrl}/ai/analyze-report'),
        headers: {
          'Content-Type': 'application/json',
          if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode({
          'reportText': text,
          if (hasFile) 'fileBase64': uploadedBase64,
          if (hasFile && uploadedMimeType != null) 'mimeType': uploadedMimeType,
          if (hasFile && uploadedFileName != null) 'fileName': uploadedFileName,
          if (auth.user?['age'] != null) 'age': auth.user!['age'],
          if (auth.user?['gender'] != null) 'sex': auth.user!['gender'],
        }),
      ).timeout(const Duration(seconds: 75));

      final data = res.body.isNotEmpty ? jsonDecode(res.body) : {};
      if (!mounted) return;
      if (res.statusCode == 200 && data['success'] == true && data['analysis'] != null) {
        setState(() {
          reportAnalysis = Map<String, dynamic>.from(data['analysis'] as Map);
        });
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((data['message'] ?? 'Unable to extract report values right now.').toString()),
            backgroundColor: const Color(0xFFDC2626),
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Unable to connect to the AI Report Scanner. Please check your connection and try again.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
    } finally {
      if (mounted) setState(() => isAnalyzingReport = false);
    }
  }

  Future<void> _fetchRealDonationHistory() async {
    setState(() => isLoading = true);
    final auth = Provider.of<AuthProvider>(context, listen: false);
    if (auth.user?['eligibility'] is Map) {
      eligibilityInfo = Map<String, dynamic>.from(auth.user!['eligibility'] as Map);
      final rawLast = eligibilityInfo!['lastDonationDateFormatted'] ??
          (eligibilityInfo!['lastDonationDate'] != null ? formatDdMmYyyy(eligibilityInfo!['lastDonationDate']) : null);
      if (rawLast != null && rawLast.toString() != 'Not available') {
        lastDonationDate = rawLast.toString();
      }
    }
    try {
      final responses = await Future.wait([
        http.get(
          Uri.parse('${auth.apiBaseUrl}/donations/history'),
          headers: {
            'Content-Type': 'application/json',
            if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}'
          },
        ).timeout(const Duration(seconds: 5)),
        http.get(
          Uri.parse('${auth.apiBaseUrl}/rewards/appointments'),
          headers: {
            if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}'
          },
        ).timeout(const Duration(seconds: 5)),
        http.get(
          Uri.parse('${auth.apiBaseUrl}/donations/certificates'),
          headers: {
            if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}'
          },
        ).timeout(const Duration(seconds: 5)),
      ]);

      final res = responses[0];
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data['success'] == true) {
          final List<dynamic> historyRows =
              (data['donations'] as List<dynamic>?) ??
              (data['completedDonations'] as List<dynamic>?) ??
              [];
          final List<dynamic> pendingRows =
              (data['pendingConfirmations'] as List<dynamic>?) ?? [];
          final Map<String, dynamic>? fetchedElig = data['eligibility'] is Map
              ? Map<String, dynamic>.from(data['eligibility'] as Map)
              : null;
          setState(() {
            donationHistory = historyRows;
            pendingConfirmations = pendingRows;
            patientConfirmedCount = int.tryParse((data['patientConfirmedCount'] ?? (data['completedDonations'] is List ? (data['completedDonations'] as List).length : patientConfirmedCount)).toString()) ?? patientConfirmedCount;
            pendingConfirmationsCount = int.tryParse((data['pendingConfirmationsCount'] ?? pendingRows.length).toString()) ?? pendingRows.length;
            if (fetchedElig != null) {
              eligibilityInfo = fetchedElig;
              final rawLast = fetchedElig['lastDonationDateFormatted'] ??
                  (fetchedElig['lastDonationDate'] != null ? formatDdMmYyyy(fetchedElig['lastDonationDate']) : null);
              lastDonationDate = (rawLast != null && rawLast.toString() != 'Not available')
                  ? rawLast.toString()
                  : null;
              if (fetchedElig['isCooldownComplete'] == false) {
                isAvailable = false;
                isCooldownChecked = false;
              }
            }
          });
        }
      }

      if (responses[1].statusCode == 200) {
        final apptData = jsonDecode(responses[1].body);
        if (apptData['success'] == true && apptData['appointments'] is List && mounted) {
          setState(() => scheduledAppointments = apptData['appointments'] as List<dynamic>);
        }
      }

      if (responses[2].statusCode == 200) {
        final certData = jsonDecode(responses[2].body);
        if (certData['success'] == true && certData['certificates'] is List && mounted) {
          setState(() => issuedCertificates = certData['certificates'] as List<dynamic>);
        }
      }
    } catch (_) {
      // Empty history if no records exist
    } finally {
      if (mounted) setState(() => isLoading = false);
    }
  }

  Future<void> _cancelScheduledAppointment(String apptId) async {
    final auth = Provider.of<AuthProvider>(context, listen: false);
    try {
      final res = await http.put(
        Uri.parse('${auth.apiBaseUrl}/rewards/appointments/$apptId'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ${auth.token}',
        },
        body: jsonEncode({'status': 'Cancelled'}),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text((data['message'] ?? 'Appointment updated').toString()),
          backgroundColor: res.statusCode == 200 ? const Color(0xFF10B981) : const Color(0xFFDC2626),
        ),
      );
      _fetchRealDonationHistory();
    } catch (_) {}
  }

  Future<void> _openGoogleMaps(double lat, double lon) async {
    final uri = Uri.parse('https://www.google.com/maps/search/?api=1&query=$lat,$lon');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _registerOrUpdateDonor() async {
    if (!_formKey.currentState!.validate()) return;
    if (eligibilityInfo?['isCooldownComplete'] == false) {
      final nextDate = eligibilityInfo?['nextEligibleDateFormatted']?.toString() ??
          formatDdMmYyyy(eligibilityInfo?['nextEligibleDate']);
      final msg = eligibilityInfo?['cooldownMessage']?.toString() ??
          'You have recently donated blood. Your next donation eligibility date is $nextDate. Please wait until your cooldown period is completed.';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(msg),
          backgroundColor: const Color(0xFFDC2626),
          duration: const Duration(seconds: 5),
        ),
      );
      return;
    }
    if (!isAgeChecked || !isWeightChecked || !isCooldownChecked || !isHealthChecked) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please complete the required information before registering to donate.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }

    setState(() => isSubmitting = true);
    final auth = Provider.of<AuthProvider>(context, listen: false);

    final payload = {
      'isAvailable': isAvailable,
      'bloodGroup': selectedBloodGroup,
      'phone': phoneController.text.trim(),
      if (ageController.text.isNotEmpty) 'age': int.tryParse(ageController.text.trim()) ?? 25,
      if (weightController.text.isNotEmpty) 'weight': int.tryParse(weightController.text.trim()) ?? 65,
      if (userLat != null && userLon != null) 'coordinates': [userLon, userLat]
    };

    try {
      final res = await http.put(
        Uri.parse('${auth.apiBaseUrl}/auth/profile'),
        headers: {
          'Content-Type': 'application/json',
          if (auth.token.isNotEmpty) 'Authorization': 'Bearer ${auth.token}'
        },
        body: jsonEncode(payload),
      ).timeout(const Duration(seconds: 5));

      final data = jsonDecode(res.body);
      if (mounted) setState(() => isSubmitting = false);
      if (!mounted) return;

      if (res.statusCode == 200 && data['success'] == true) {
        auth.setAuth(auth.token, data['user']);
        _fetchRealDonationHistory();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('You are registered as a blood donor. Thank you for helping save lives! ❤️'),
            backgroundColor: Color(0xFF10B981),
            duration: Duration(seconds: 4),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((data['message'] ?? 'Unable to update donor registration right now.').toString()),
            backgroundColor: const Color(0xFFDC2626),
            duration: const Duration(seconds: 5),
          ),
        );
      }
    } catch (e) {
      debugPrint('Donor profile update error: $e');
      if (mounted) {
        setState(() => isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Network error updating donor profile. Please try again.'),
            backgroundColor: Color(0xFFDC2626),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    if (!auth.isDonor) {
      return Scaffold(
        appBar: AppBar(
          title: const Text('Donate Blood'),
          backgroundColor: const Color(0xFF1E2430),
        ),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.all(24.0),
            child: Text(
              'Donor registration and eligibility checks are available only for Blood Donor accounts.\nSwitch your role in Profile & Settings to donate blood.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 14),
            ),
          ),
        ),
      );
    }
    final user = auth.user;
    final userName = user?['name'] ?? 'Donor Profile';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Donate Blood'),
        backgroundColor: const Color(0xFF1E2430),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header Card with Synchronized Availability Badge
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [Color(0xFF047857), Color(0xFF10B981)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Text('❤️', style: TextStyle(fontSize: 32)),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                userName,
                                style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.bold),
                              ),
                              const SizedBox(height: 2),
                              const Text(
                                'Donor Profile & Availability Management',
                                style: TextStyle(color: Color(0xD9FFFFFF), fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: isAvailable ? Colors.green.shade900 : Colors.grey.shade800,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(color: isAvailable ? const Color(0xFF10B981) : Colors.grey),
                          ),
                          child: Text(
                            isAvailable ? '🟢 Available' : '⚪ Unavailable',
                            style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              // 1. DONOR PROFILE SUMMARY
              const Text(
                '1. Donor Profile',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 12),

              Card(
                color: const Color(0xFF121620),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: BorderSide(color: Colors.white.withOpacity(0.08)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    children: [
                      _profileRow('Full Name', userName),
                      _profileRow('Blood Group', selectedBloodGroup),
                      _profileRow('Phone Number', phoneController.text.isNotEmpty ? phoneController.text : 'Not provided'),
                      _profileRow('Age', ageController.text.isNotEmpty ? '${ageController.text} yrs' : 'Not set'),
                      _profileRow('Last Donation Date', lastDonationDate ?? 'No completed donation recorded'),
                    ],
                  ),
                ),
              ),

              const SizedBox(height: 12),
              buildDonorConfirmationStatsCard(
                confirmedCount: patientConfirmedCount,
                pendingCount: pendingConfirmationsCount,
                eligibility: eligibilityInfo,
              ),
              if (eligibilityInfo != null) ...[
                const SizedBox(height: 12),
                buildDonorEligibilitySummaryCard(eligibility: eligibilityInfo),
              ],

              const SizedBox(height: 20),

              // 2. REAL-TIME GPS LOCATION TAKEN DIRECTLY
              const Text(
                '2. Real-Time Location (Direct GPS)',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 8),

              Card(
                color: const Color(0xFF121620),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: BorderSide(color: const Color(0xFF00D2FF).withOpacity(0.3)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.my_location, color: Color(0xFF00D2FF), size: 22),
                          const SizedBox(width: 10),
                          const Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('📍 Current Location', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                                Text('Location detected automatically', style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12)),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: _showEditLocationDialog,
                            icon: const Icon(Icons.edit_location_alt, color: Color(0xFF00D2FF), size: 20),
                            tooltip: 'Set / Edit Custom Location',
                          ),
                          IconButton(
                            onPressed: _detectGpsLocation,
                            icon: const Icon(Icons.refresh, color: Color(0xFF00D2FF), size: 20),
                            tooltip: 'Auto-Detect Real-Time Location',
                          )
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        readableLocation,
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                      ),
                      const SizedBox(height: 12),
                      if (userLat != null && userLon != null)
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: () => _openGoogleMaps(userLat!, userLon!),
                                icon: const Icon(Icons.map, size: 16, color: Color(0xFF00D2FF)),
                                label: const Text('Google Maps', style: TextStyle(color: Color(0xFF00D2FF), fontWeight: FontWeight.bold, fontSize: 12)),
                                style: OutlinedButton.styleFrom(side: const BorderSide(color: Color(0xFF00D2FF))),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: _showEditLocationDialog,
                                icon: const Icon(Icons.edit, size: 16, color: Colors.black),
                                label: const Text('Edit Location', style: TextStyle(color: Colors.black, fontWeight: FontWeight.bold, fontSize: 12)),
                                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D2FF)),
                              ),
                            ),
                          ],
                        ),
                    ],
                  ),
                ),
              ),

              const SizedBox(height: 20),

              // 3. UPLOAD / ANALYZE BLOOD REPORTS
              const Text(
                '3. Upload Blood Lab Report (AI Screening)',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 8),

              Card(
                color: const Color(0xFF121620),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: BorderSide(color: const Color(0xFF8B5CF6).withOpacity(0.3)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Row(
                            children: [
                              Icon(Icons.cloud_upload_outlined, color: Color(0xFF8B5CF6), size: 22),
                              SizedBox(width: 8),
                              Text('Upload Lab Report Document', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                            ],
                          ),
                          ElevatedButton.icon(
                            onPressed: _pickReportFile,
                            icon: const Icon(Icons.upload_file, size: 16, color: Colors.white),
                            label: Text(isFileAttached ? 'Change File' : 'Upload File', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF8B5CF6)),
                          )
                        ],
                      ),
                      const SizedBox(height: 12),

                      if (!isFileAttached)
                        InkWell(
                          onTap: _pickReportFile,
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            width: double.infinity,
                            padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 16),
                            decoration: BoxDecoration(
                              color: const Color(0xFF1E2430),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: const Color(0xFF8B5CF6).withOpacity(0.4), width: 1.5),
                            ),
                            child: const Column(
                              children: [
                                Icon(Icons.folder_open_rounded, color: Color(0xFF8B5CF6), size: 40),
                                SizedBox(height: 8),
                                Text(
                                  'Click to Upload Blood Lab Report File',
                                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  'Supported formats: PDF, JPG, PNG, Medical Scans (Max 10 MB)',
                                  style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
                                ),
                              ],
                            ),
                          ),
                        )
                      else
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF1E2430),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFF10B981).withOpacity(0.4)),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.picture_as_pdf, color: Color(0xFFEF4444), size: 32),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      uploadedFileName ?? 'Uploaded Medical Report',
                                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      '${uploadedFileSize ?? '1.4 MB'} • 🟢 Attached & Ready for AI Evaluation',
                                      style: const TextStyle(color: Color(0xFF10B981), fontSize: 11, fontWeight: FontWeight.w600),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close, color: Colors.grey, size: 20),
                                onPressed: () {
                                  setState(() {
                                    isFileAttached = false;
                                    uploadedFileName = null;
                                    uploadedFileSize = null;
                                    uploadedMimeType = null;
                                    uploadedBase64 = null;
                                    reportTextController.clear();
                                  });
                                },
                              )
                            ],
                          ),
                        ),

                      const SizedBox(height: 12),
                      TextField(
                        controller: reportTextController,
                        maxLines: 4,
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        decoration: InputDecoration(
                          labelText: 'Lab Report Metrics (from your report)',
                          hintText: 'Paste real report values e.g. Hemoglobin: 13.8 g/dL, WBC: 6500 /mcL, Platelets: 250000 /mcL',
                          hintStyle: const TextStyle(color: Colors.grey, fontSize: 11),
                          labelStyle: const TextStyle(color: Colors.white70, fontSize: 12),
                          filled: true,
                          fillColor: const Color(0xFF1E2430),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        height: 46,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF8B5CF6),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          onPressed: isAnalyzingReport ? null : _analyzeBloodReport,
                          icon: const Icon(Icons.analytics, size: 18),
                          label: isAnalyzingReport
                              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                              : const Text('Extract Report Values with AI', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                        ),
                      ),
                      if (reportAnalysis != null) ...[
                        const SizedBox(height: 14),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF8B5CF6).withOpacity(0.12),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFF8B5CF6).withOpacity(0.3)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text('AI Extraction (Staff Review Needed):', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                                  Flexible(
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                      decoration: BoxDecoration(
                                        color: Colors.orange.shade900,
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        (reportAnalysis!['donationEligibility'] ?? 'Pending Medical Staff Approval').toString(),
                                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 10),
                                      ),
                                    ),
                                  )
                                ],
                              ),
                              const SizedBox(height: 8),
                              if (reportAnalysis!['extractedValues'] != null) ...[
                                Text('Hemoglobin: ${reportAnalysis!['extractedValues']['hemoglobin']}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                                Text('WBC Count: ${reportAnalysis!['extractedValues']['wbc']}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                                Text('Platelet Count: ${reportAnalysis!['extractedValues']['platelets']}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                              ],
                            ],
                          ),
                        ),
                      ]
                    ],
                  ),
                ),
              ),

              const SizedBox(height: 20),

              // 4. DONATION AVAILABILITY TOGGLE
              const Text(
                '4. Donation Availability',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 8),

              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                decoration: BoxDecoration(
                  color: const Color(0xFF121620),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: isAvailable ? const Color(0xFF10B981).withOpacity(0.3) : Colors.grey.withOpacity(0.3)),
                ),
                child: Material(
                  color: Colors.transparent,
                  child: SwitchListTile(
                    activeColor: const Color(0xFF10B981),
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      isAvailable ? '🟢 Available to Donate' : '⚪ Currently Unavailable',
                      style: TextStyle(
                        color: isAvailable ? const Color(0xFF10B981) : Colors.grey,
                        fontWeight: FontWeight.bold,
                        fontSize: 15,
                      ),
                    ),
                    subtitle: const Text(
                      'Toggle whether emergency requests & nearby donors search can discover you.',
                      style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
                    ),
                    value: isAvailable,
                    onChanged: (val) {
                      if (val == true && eligibilityInfo?['isCooldownComplete'] == false) {
                        final nextDate = eligibilityInfo?['nextEligibleDateFormatted']?.toString() ??
                            formatDdMmYyyy(eligibilityInfo?['nextEligibleDate']);
                        final msg = eligibilityInfo?['cooldownMessage']?.toString() ??
                            'You have recently donated blood. Your next donation eligibility date is $nextDate. Please wait until your cooldown period is completed.';
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(msg),
                            backgroundColor: const Color(0xFFDC2626),
                            duration: const Duration(seconds: 5),
                          ),
                        );
                        return;
                      }
                      setState(() => isAvailable = val);
                    },
                  ),
                ),
              ),

              const SizedBox(height: 20),

              // 5. DONATION ELIGIBILITY DECLARATION
              const Text(
                '5. Health Eligibility Checklist',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 8),

              CheckboxListTile(
                activeColor: const Color(0xFF10B981),
                contentPadding: EdgeInsets.zero,
                title: const Text('Age is between 18 and 65 years', style: TextStyle(color: Colors.white70, fontSize: 13)),
                value: isAgeChecked,
                onChanged: (v) => setState(() => isAgeChecked = v ?? false),
              ),
              CheckboxListTile(
                activeColor: const Color(0xFF10B981),
                contentPadding: EdgeInsets.zero,
                title: const Text('Body weight is 50 kg or above', style: TextStyle(color: Colors.white70, fontSize: 13)),
                value: isWeightChecked,
                onChanged: (v) => setState(() => isWeightChecked = v ?? false),
              ),
              CheckboxListTile(
                activeColor: const Color(0xFF10B981),
                contentPadding: EdgeInsets.zero,
                title: const Text('No blood donation made in the past 90 days', style: TextStyle(color: Colors.white70, fontSize: 13)),
                value: isCooldownChecked,
                onChanged: (v) => setState(() => isCooldownChecked = v ?? false),
              ),
              CheckboxListTile(
                activeColor: const Color(0xFF10B981),
                contentPadding: EdgeInsets.zero,
                title: const Text('Free from fever, infection, or major medical complications', style: TextStyle(color: Colors.white70, fontSize: 13)),
                value: isHealthChecked,
                onChanged: (v) => setState(() => isHealthChecked = v ?? false),
              ),

              const SizedBox(height: 20),

              // REGISTER AS BLOOD DONOR BUTTON
              SizedBox(
                width: double.infinity,
                height: 50,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: isSubmitting ? null : _registerOrUpdateDonor,
                  child: isSubmitting
                      ? const CircularProgressIndicator(color: Colors.white)
                      : const Text('Register as Blood Donor', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                ),
              ),

              const SizedBox(height: 28),

              // 6. REAL DONATION HISTORY FROM MONGODB
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    '6. Donation History',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                  ),
                  IconButton(
                    onPressed: _fetchRealDonationHistory,
                    icon: const Icon(Icons.refresh, color: Color(0xFF10B981), size: 20),
                    tooltip: 'Refresh History',
                  )
                ],
              ),
              const SizedBox(height: 8),

              if (pendingConfirmations.isNotEmpty) ...[
                const Text(
                  'Pending Patient Confirmations',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFFFBBF24)),
                ),
                const SizedBox(height: 8),
                ...pendingConfirmations.map((pItem) {
                  final p = Map<String, dynamic>.from(pItem as Map);
                  final bg = (p['bloodGroup'] ?? 'O+').toString();
                  final hName = (p['hospitalName'] ?? 'Donation Location').toString();
                  final pName = (p['patientName'] ?? 'Patient').toString();
                  final dStr = p['donationDateFormatted']?.toString() ?? formatDdMmYyyy(p['donationDate']);
                  return Card(
                    color: const Color(0xFF1F1B12),
                    margin: const EdgeInsets.only(bottom: 10),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: const Color(0xFFF59E0B).withOpacity(0.4)),
                    ),
                    child: ListTile(
                      leading: CircleAvatar(
                        backgroundColor: const Color(0xFFF59E0B).withOpacity(0.2),
                        child: Text(bg, style: const TextStyle(color: Color(0xFFFBBF24), fontWeight: FontWeight.bold, fontSize: 13)),
                      ),
                      title: Text('$hName • Patient: $pName', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
                      subtitle: Text('Accepted Date: $dStr • Units: ${p['units'] ?? 1} unit(s)', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12)),
                      trailing: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(color: const Color(0xFFF59E0B).withOpacity(0.2), borderRadius: BorderRadius.circular(6)),
                        child: const Text('Pending Patient Confirmation', style: TextStyle(color: Color(0xFFFBBF24), fontSize: 10, fontWeight: FontWeight.bold)),
                      ),
                    ),
                  );
                }),
                const SizedBox(height: 12),
              ],

              if (isLoading)
                const Center(child: Padding(padding: EdgeInsets.all(20), child: CircularProgressIndicator(color: Color(0xFF10B981))))
              else if (donationHistory.isEmpty && pendingConfirmations.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: const Color(0xFF121620),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: Colors.white.withOpacity(0.05)),
                  ),
                  child: const Center(
                    child: Text(
                      'No donation history available.',
                      style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 13),
                    ),
                  ),
                )
              else
                ListView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: donationHistory.length,
                  itemBuilder: (ctx, index) {
                    final item = donationHistory[index];
                    final dateStr = item['donationDateFormatted']?.toString() ??
                        formatDdMmYyyy(item['donationDate'] ?? item['createdAt']);
                    final confirmTimeStr = formatConfirmDateTime(item['confirmedAt']);
                    final hospitalName = item['hospitalName']?.toString().isNotEmpty == true
                        ? item['hospitalName'].toString()
                        : (item['hospital'] != null && item['hospital']['name'] != null
                            ? item['hospital']['name'].toString()
                            : 'Donation Location');
                    final patientName = (item['patientName'] ?? '').toString();
                    final bg = (item['bloodGroup'] ?? 'O+').toString();
                    final rawStatus = (item['confirmationStatus'] ?? item['status'] ?? 'Patient Confirmed').toString();
                    final status = rawStatus == 'Completed' ? 'Patient Confirmed' : rawStatus;
                    final units = item['units'] ?? item['unitsDonated'] ?? 1;
                    final nextEligStr = item['nextEligibleDateFormatted']?.toString() ??
                        (item['nextEligibleDate'] != null ? formatDdMmYyyy(item['nextEligibleDate']) : null);
                    final bool isConfirmed = status == 'Patient Confirmed';
                    final Color statusColor = isConfirmed
                        ? const Color(0xFF10B981)
                        : (status == 'Not Received' || status == 'Cancelled' ? Colors.redAccent : Colors.orange);

                    return Card(
                      color: const Color(0xFF121620),
                      margin: const EdgeInsets.only(bottom: 10),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: statusColor.withOpacity(0.2),
                          child: Text(bg, style: TextStyle(color: statusColor, fontWeight: FontWeight.bold, fontSize: 13)),
                        ),
                        title: Text(
                          patientName.isNotEmpty ? '$hospitalName • Patient: $patientName' : hospitalName,
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Donation Date: $dateStr • Units: $units unit(s)',
                              style: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
                            ),
                            if (confirmTimeStr.isNotEmpty)
                              Text(
                                isConfirmed ? 'Confirmed at: $confirmTimeStr' : 'Updated at: $confirmTimeStr',
                                style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11),
                              ),
                            if (isConfirmed && nextEligStr != null && nextEligStr != 'Not available')
                              Padding(
                                padding: const EdgeInsets.only(top: 2),
                                child: Text(
                                  'Next Eligible Date: $nextEligStr',
                                  style: const TextStyle(color: Color(0xFF93C5FD), fontSize: 11, fontWeight: FontWeight.w500),
                                ),
                              ),
                          ],
                        ),
                        trailing: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          decoration: BoxDecoration(
                            color: statusColor.withOpacity(0.2),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            status,
                            style: TextStyle(
                              color: statusColor,
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),

              if (scheduledAppointments.isNotEmpty) ...[
                const SizedBox(height: 24),
                const Text(
                  '7. Scheduled Appointments',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                ),
                const SizedBox(height: 8),
                ...scheduledAppointments.map((appt) {
                  final aMap = Map<String, dynamic>.from(appt as Map);
                  final apptId = (aMap['_id'] ?? aMap['id'] ?? '').toString();
                  final hName = (aMap['hospitalName'] ?? aMap['hospital']?['name'] ?? 'Blood Centre').toString();
                  final dStr = formatDdMmYyyy(aMap['donationDate']);
                  return Card(
                    color: const Color(0xFF121620),
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      leading: const Icon(Icons.event, color: Color(0xFF00D2FF)),
                      title: Text(hName, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                      subtitle: Text(
                        'Date: $dStr • ${aMap['donationType'] ?? 'Whole Blood'} (${aMap['bloodGroup'] ?? ''})',
                        style: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
                      ),
                      trailing: TextButton(
                        onPressed: apptId.isEmpty ? null : () => _cancelScheduledAppointment(apptId),
                        child: const Text('Cancel', style: TextStyle(color: Colors.redAccent)),
                      ),
                    ),
                  );
                }),
              ],

              if (issuedCertificates.isNotEmpty) ...[
                const SizedBox(height: 20),
                const Text(
                  '8. Verified Donation Certificates',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.white),
                ),
                const SizedBox(height: 8),
                ...issuedCertificates.map((cert) {
                  final cMap = Map<String, dynamic>.from(cert as Map);
                  return Card(
                    color: const Color(0xFF121620),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: const Color(0xFF10B981).withOpacity(0.35)),
                    ),
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      leading: const Icon(Icons.verified, color: Color(0xFF10B981)),
                      title: Text(
                        '${cMap['certificateId'] ?? 'Certificate'} • ${cMap['bloodGroup'] ?? ''}',
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                      ),
                      subtitle: Text(
                        '${cMap['hospitalName'] ?? ''} • Date: ${formatDdMmYyyy(cMap['donationDate'])} • Status: Patient Confirmed',
                        style: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
                      ),
                    ),
                  );
                }),
              ],

              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }

  Widget _profileRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 13)),
          Text(value, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
        ],
      ),
    );
  }
}


