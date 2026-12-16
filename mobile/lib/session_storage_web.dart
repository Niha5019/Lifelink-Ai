// ignore: avoid_web_libraries_in_flutter
import 'dart:html' as html;
import 'dart:convert';

const String _tokenKey = 'lifelink_mobile_token';
const String _userKey = 'lifelink_mobile_user';

Map<String, dynamic>? loadStoredAuthSession() {
  try {
    final token = html.window.sessionStorage[_tokenKey];
    final rawUser = html.window.sessionStorage[_userKey];
    if (token == null || token.isEmpty || rawUser == null || rawUser.isEmpty) {
      return null;
    }
    final decoded = jsonDecode(rawUser);
    if (decoded is Map<String, dynamic>) {
      return {'token': token, 'user': decoded};
    }
    if (decoded is Map) {
      return {'token': token, 'user': Map<String, dynamic>.from(decoded)};
    }
  } catch (_) {}
  return null;
}

void saveStoredAuthSession(String token, Map<String, dynamic> user) {
  try {
    html.window.sessionStorage[_tokenKey] = token;
    html.window.sessionStorage[_userKey] = jsonEncode(user);
  } catch (_) {}
}

void clearStoredAuthSession() {
  try {
    html.window.sessionStorage.remove(_tokenKey);
    html.window.sessionStorage.remove(_userKey);
  } catch (_) {}
}

void clearPasswordResetUrlFromBrowser() {
  try {
    html.window.history.replaceState(null, '', '/');
  } catch (_) {}
}
