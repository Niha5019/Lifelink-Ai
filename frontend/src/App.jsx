import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { RequestOverviewStats, RequestOverviewSections } from './components/requestBlood/RequestOverviewSections';
import { SubmitBloodRequestForm } from './components/requestBlood/SubmitBloodRequestForm';
import { RequestTrackingView } from './components/requestBlood/RequestTrackingView';
import { NearbyDonorsView } from './components/requestBlood/NearbyDonorsView';
import { DonorOverviewStats, DonorOverviewSections } from './components/donor/DonorOverviewSections';
import { DonorNearbyRequestsView } from './components/donor/DonorNearbyRequestsView';
import { RequestDetailsModal } from './components/donor/RequestDetailsModal';
import AiHealthAssistantView from './components/assistant/AiHealthAssistantView';
import { ForgotPasswordModal, ResetPasswordScreen } from './components/desktop/AuthForgotResetModal';
import { PatientOtpConfirmModal } from './components/desktop/PatientOtpConfirmModal';
import { MedicalReportScannerView } from './components/desktop/MedicalReportScannerView';
import { DesktopAnalyticsCharts } from './components/desktop/DesktopAnalyticsCharts';

const API_HOST = typeof window !== 'undefined' && window.location && window.location.hostname ? window.location.hostname : 'localhost';
const IS_HTTPS_ORIGIN = typeof window !== 'undefined' && window.location && window.location.protocol === 'https:';
const SOCKET_ORIGIN = import.meta.env.VITE_SOCKET_URL || `${IS_HTTPS_ORIGIN ? 'https' : 'http'}://${API_HOST}:5000`;
const API_BASE = import.meta.env.VITE_API_BASE_URL || `${SOCKET_ORIGIN}/api`;

export default function App() {
  // Auth State
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [user, setUser] = useState(JSON.parse(localStorage.getItem('user') || 'null'));
  const currentUserId = user?._id || user?.id || '';
  const rawUserRole = (user?.role || '').toString().trim();
  const isDonor = rawUserRole.toUpperCase() === 'DONOR';
  const isHospital = false;
  const isUser = !isDonor;
  const currentUserRole = isDonor ? 'DONOR' : 'REQUEST_BLOOD_USER';
  const [authMode, setAuthMode] = useState('login'); // 'login' or 'register'
  const [view, setView] = useState('landing'); // 'landing', 'login', 'register'
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetPasswordToken, setResetPasswordToken] = useState(() => {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    if (hash.startsWith('#/reset-password')) {
      const qIdx = hash.indexOf('?');
      const params = qIdx >= 0 ? new URLSearchParams(hash.slice(qIdx + 1)) : new URLSearchParams('');
      return params.get('token') || '';
    }
    return null;
  });
  const [patientConfirmTarget, setPatientConfirmTarget] = useState(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
  // Auth Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [role, setRole] = useState('DONOR');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [lat, setLat] = useState('17.4399'); // Default Hyderabad Lat
  const [lon, setLon] = useState('78.4983'); // Default Hyderabad Lon

  // Real-time GPS Location State
  const [gpsLat, setGpsLat] = useState('17.4399');
  const [gpsLon, setGpsLon] = useState('78.4983');
  const [gpsAddress, setGpsAddress] = useState('Jubilee Hills, Hyderabad (Default GPS)');
  const [isFetchingGps, setIsFetchingGps] = useState(false);

  // Active Sidebar & Topbar tabs
  const [activeTab, setActiveTab] = useState('dashboard');
  const [activeNavId, setActiveNavId] = useState('dashboard');
  useEffect(() => {
    if (activeTab !== 'dashboard') {
      setActiveNavId(activeTab);
    } else if (!['my_requests_scroll', 'assigned_donor_scroll', 'request_history_scroll', 'chat_assigned_donor', 'donor_active_donation_scroll', 'donor_history_scroll', 'donor_eligibility_scroll', 'chat_requester'].includes(activeNavId)) {
      setActiveNavId('dashboard');
    }
  }, [activeTab]);

  // Enforce role-based dashboard tab isolation
  useEffect(() => {
    if (!token || !user) return;
    if (isDonor && ['request_blood', 'nearby_donors', 'emergency_sos', 'blood_stock', 'shortage_map', 'hospital_portal', 'hospitals'].includes(activeTab)) {
      setActiveTab('dashboard');
      setActiveNavId('dashboard');
    } else if (isUser && ['donate_blood', 'nearby_requests', 'blood_stock', 'shortage_map', 'hospital_portal', 'hospitals'].includes(activeTab)) {
      setActiveTab('dashboard');
      setActiveNavId('dashboard');
    }
  }, [token, user, activeTab, isDonor, isUser]);
  const [language, setLanguage] = useState('English');
  const [darkMode, setDarkMode] = useState(true);

  // Filter & Search states for Nearby Donors & Requests
  const [donorFilterGroup, setDonorFilterGroup] = useState('All');
  const [donorMaxDistance, setDonorMaxDistance] = useState(30);
  const [donorSearch, setDonorSearch] = useState('');
  const [donorOnlyAvailable, setDonorOnlyAvailable] = useState(true);

  const [requestUrgencyFilter, setRequestUrgencyFilter] = useState('All');
  const [requestMaxDistance, setRequestMaxDistance] = useState(30);
  const [selectedRequestForDetails, setSelectedRequestForDetails] = useState(null);
  const [donorActionBanner, setDonorActionBanner] = useState(null);
  const [submittingRequestId, setSubmittingRequestId] = useState(null);

  // Live Blood Map Layers Toggle State
  const [liveMapLayers, setLiveMapLayers] = useState({
    donors: true,
    requests: true,
    hospitals: true,
    bloodBanks: true
  });

  // Mobile App Link Modal State
  const [showMobileLinkModal, setShowMobileLinkModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const networkHost = (typeof window !== 'undefined' && window.location.hostname)
    ? window.location.hostname
    : 'localhost';
  const mobileWebUrl = `http://${networkHost}:5173/`;
  const flutterWebUrl = `http://${networkHost}:8080/`;

  // Nearby Hospitals & Blood Banks Filters (Desktop Parity)
  const [centerRadius, setCenterRadius] = useState(5);
  const [centerType, setCenterType] = useState('All');
  const [centerBloodGroup, setCenterBloodGroup] = useState('All');
  const [centerSearch, setCenterSearch] = useState('');
  const [centerLoading, setCenterLoading] = useState(false);
  const [centerError, setCenterError] = useState('');
  const [centerMeta, setCenterMeta] = useState(null);

  // Profile Edit State
  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    address: user?.address || '',
    profilePhoto: user?.profilePhoto || '',
    bloodGroup: user?.bloodGroup || 'O+',
    gender: user?.gender || '',
    role: (user?.role || '').toString().trim().toUpperCase() === 'DONOR' ? 'DONOR' : 'REQUEST_BLOOD_USER',
    isAvailable: user?.isAvailable !== undefined ? user.isAvailable : true,
    age: user?.age || 26,
    weight: user?.weight || 68,
    emergencyContactName: '',
    emergencyContactPhone: '',
    lat: user?.location?.coordinates ? user.location.coordinates[1] : '17.4399',
    lon: user?.location?.coordinates ? user.location.coordinates[0] : '78.4983',
    locationConsent: user?.locationConsent ?? false
  });
  const [editProfileMsg, setEditProfileMsg] = useState('');
  const [showManualProfileMap, setShowManualProfileMap] = useState(false);
  const [isSavingProfileGps, setIsSavingProfileGps] = useState(false);
  const [profileGpsStatus, setProfileGpsStatus] = useState('');

  // Hospital Dashboard / Inventory States
  const [inventory, setInventory] = useState({});
  const [predictions, setPredictions] = useState({});
  const [recentRequests, setRecentRequests] = useState([]);
  const [dbDonors, setDbDonors] = useState([]);
  const [dbCenters, setDbCenters] = useState([]);
  const [dashboardStats, setDashboardStats] = useState({
    totalDonors: 0,
    totalPatients: 0,
    totalRequests: 0,
    activeRequests: 0,
    completedRequests: 0,
    totalHospitals: 0
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  
  // Custom form states for blood request
  const [reqHospitalName, setReqHospitalName] = useState('');
  const [reqAddress, setReqAddress] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqLocationLat, setReqLocationLat] = useState('');
  const [reqLocationLon, setReqLocationLon] = useState('');
  const [reqLocationSource, setReqLocationSource] = useState('');
  const [reqLocationConsent, setReqLocationConsent] = useState(false);
  const [reqLocationStatus, setReqLocationStatus] = useState('Click "Use My Current Location" to capture GPS or click on the map below to select manually.');
  const [isLocatingReqGps, setIsLocatingReqGps] = useState(false);
  const [showManualReqMap, setShowManualReqMap] = useState(true);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const submittingRequestLockRef = useRef(false);
  const isSendingDirectReqRef = useRef(false);

  // Emergency SOS State
  const [sosActive, setSosActive] = useState(false);
  const [sosStats, setSosStats] = useState({
    hospitalsAlerted: 0,
    donorsNotified: 0,
    donorEta: 'N/A',
    donorDistance: 'N/A'
  });

  // E2E Simulation States
  const [socket, setSocket] = useState(null);
  const [isOnline, setIsOnline] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simRequestId, setSimRequestId] = useState(null);
  const [simStatus, setSimStatus] = useState('Pending'); // 'Pending', 'AI Matching', 'Donors Notified', 'Accepted', 'Collected', 'Completed'
  const [simMessage, setSimMessage] = useState('');
  const [simDonor, setSimDonor] = useState(null);
  const [simRequest, setSimRequest] = useState(null);

  // Quick SOS Form State
  const [reqPatient, setReqPatient] = useState('');
  const [reqBloodGroup, setReqBloodGroup] = useState('O+');
  const [reqUnits, setReqUnits] = useState(2);
  const [reqUrgency, setReqUrgency] = useState('Normal');
  const [matchedDonors, setMatchedDonors] = useState([]);
  const [matchedRequestMeta, setMatchedRequestMeta] = useState(null);
  const [isMatchingLoading, setIsMatchingLoading] = useState(false);
  const [modalMatchedDonors, setModalMatchedDonors] = useState([]);
  const [isModalMatchesLoading, setIsModalMatchesLoading] = useState(false);
  const [modalMatchesError, setModalMatchesError] = useState('');

  // Premium Features State
  const [isWalletFlipped, setIsWalletFlipped] = useState(false);
  const [tickerAlerts, setTickerAlerts] = useState([]);

  // Donor Text Messaging, Live Route Map & Member Request Matching State
  const [activeDonorForMsg, setActiveDonorForMsg] = useState(null);
  const [donorMsgInput, setDonorMsgInput] = useState('');
  const [donorChatLogs, setDonorChatLogs] = useState({});
  const [chatError, setChatError] = useState('');
  const [activeDonorForRoute, setActiveDonorForRoute] = useState(null);
  const [activeRequestForDonors, setActiveRequestForDonors] = useState(null);
  const [activeTrackingData, setActiveTrackingData] = useState(null);
  const [isSharingLiveLocation, setIsSharingLiveLocation] = useState(false);
  const [locationPermissionError, setLocationPermissionError] = useState('');
  const liveWatchIdRef = useRef(null);
  const activeDonorForMsgRef = useRef(null);
  const simRequestIdRef = useRef(null);

  // Real Notification System States
  const [notifications, setNotifications] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [selectedDonorForRequest, setSelectedDonorForRequest] = useState(null);
  const [sendRequestModalOpen, setSendRequestModalOpen] = useState(false);
  const [directReqHospital, setDirectReqHospital] = useState('Apollo Hospital, Jubilee Hills');
  const [directReqPhone, setDirectReqPhone] = useState('');
  const [directReqUnits, setDirectReqUnits] = useState(1);
  const [directReqUrgency, setDirectReqUrgency] = useState('Critical');
  const [directReqNotes, setDirectReqNotes] = useState('');
  const [isSendingDirectReq, setIsSendingDirectReq] = useState(false);

  // Fetch Notifications from MongoDB
  const fetchNotifications = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/notifications`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setNotifications(data.notifications || []);
        setUnreadNotificationCount(data.unreadCount || 0);
      }
    } catch (err) {
      console.error('Error fetching notifications:', err);
    }
  };

  // Mark All Notifications as Read
  const markNotificationsRead = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/notifications/mark-read`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setUnreadNotificationCount(0);
        fetchNotifications();
      }
    } catch (err) {
      console.error('Error marking notifications read:', err);
    }
  };

  // Mark Single Notification as Read
  const markSingleNotificationRead = async (id) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/notifications/${id}/read`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
        setUnreadNotificationCount(prev => Math.max(0, prev - 1));
      }
    } catch (err) {
      console.error('Error marking single notification read:', err);
    }
  };

  const generateSubmissionId = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `sub-${crypto.randomUUID()}`;
    }
    return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  };

  const getOrCreateSubmissionKey = (scopeKey, fingerprint) => {
    const storageKey = `lifelink_pending_${scopeKey}`;
    try {
      const cachedRaw = sessionStorage.getItem(storageKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && cached.fingerprint === fingerprint && cached.submissionId) {
          return cached.submissionId;
        }
      }
      const nextId = generateSubmissionId();
      sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, submissionId: nextId, createdAt: Date.now() }));
      return nextId;
    } catch (_) {
      return generateSubmissionId();
    }
  };

  const clearPendingSubmissionKey = (scopeKey) => {
    try {
      sessionStorage.removeItem(`lifelink_pending_${scopeKey}`);
    } catch (_) {}
  };

  const dedupeRequestsList = (items = []) => {
    const map = new Map();
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const rawId = item._id || item.id || item.requestId;
      if (!rawId) continue;
      const key = String(rawId);
      const existing = map.get(key);
      if (!existing || (!existing._id && item._id)) {
        map.set(key, { ...existing, ...item, _id: item._id || existing?._id || key });
      }
    }
    return Array.from(map.values());
  };

  // Send Direct Blood Request to a Specific Donor
  const handleSendDirectBloodRequest = async (e) => {
    e.preventDefault();
    if (!selectedDonorForRequest || isSendingDirectReqRef.current) return;
    isSendingDirectReqRef.current = true;
    setIsSendingDirectReq(true);

    const donorIdVal = selectedDonorForRequest._id || selectedDonorForRequest.id;
    const fingerprint = JSON.stringify({
      donorIdVal,
      bloodGroup: selectedDonorForRequest.bloodGroup || 'O+',
      units: directReqUnits || 1,
      hospital: directReqHospital || 'Apollo Hospital',
      urgency: directReqUrgency || 'Critical',
      notes: directReqNotes || ''
    });
    const submissionId = getOrCreateSubmissionKey('direct_request', fingerprint);

    const body = {
      donorId: donorIdVal,
      patientName: user?.name || 'Emergency Patient',
      bloodGroup: selectedDonorForRequest.bloodGroup || 'O+',
      unitsRequired: directReqUnits || 1,
      hospitalName: directReqHospital || 'Apollo Hospital',
      contactPhone: directReqPhone || user?.phone || '+91 98765 43210',
      urgency: directReqUrgency || 'Critical',
      additionalDetails: directReqNotes || 'Urgent requirement for blood.',
      coordinates: user?.location?.coordinates || [78.4983, 17.4399],
      submissionId
    };

    try {
      const res = await fetch(`${API_BASE}/requests/send-to-donor`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': submissionId
        },
        body: JSON.stringify(body)
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        clearPendingSubmissionKey('direct_request');
        if (data.request) {
          setRecentRequests(prev => dedupeRequestsList([data.request, ...prev]));
        }
        alert(
          data.duplicatePrevented
            ? `Your existing blood request to ${selectedDonorForRequest.name} is already saved.`
            : `🎉 Blood request sent successfully to ${selectedDonorForRequest.name}! Real notification created.`
        );
        setSendRequestModalOpen(false);
        setDirectReqNotes('');
        fetchActiveRequests();
        fetchNotifications();
      } else {
        alert(data.message || 'Failed to send request to donor.');
      }
    } catch (err) {
      alert('Error sending request to donor. Please check server connection.');
    } finally {
      isSendingDirectReqRef.current = false;
      setIsSendingDirectReq(false);
    }
  };

  // Donor Accept or Reject Incoming Blood Request (Donors only)
  const handleDonorRespond = async (requestId, action) => {
    if (!isDonor) return;
    if (submittingRequestId === requestId) return;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/donor-respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setDonorActionBanner({ type: 'success', text: data.message });
        fetchNotifications();
        fetchActiveRequests();
        fetchEligibility();
        fetchCurrentUser();
      } else {
        setDonorActionBanner({ type: 'error', text: data.message || 'Failed to respond to request.' });
        fetchActiveRequests();
      }
    } catch (err) {
      setDonorActionBanner({ type: 'error', text: 'Error responding to request. Please check server connection.' });
    } finally {
      setSubmittingRequestId(null);
    }
  };

  // Unified Accept Handler (Donors only; supports targeted & broadcast compatible blood requests)
  const handleAcceptBloodRequest = async (req) => {
    if (!isDonor) return;
    const reqId = req._id || req.id;
    if (submittingRequestId === reqId) return;
    const isTargetedToMe = req.targetDonor && (
      req.targetDonor === currentUserId ||
      req.targetDonor?._id === currentUserId ||
      req.targetDonor === user?.id ||
      req.targetDonor?._id === user?.id
    );

    if (isTargetedToMe) {
      return handleDonorRespond(reqId, 'accept');
    }

    setSubmittingRequestId(reqId);
    try {
      const res = await fetch(`${API_BASE}/requests/${reqId}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setDonorActionBanner({ type: 'success', text: data.message || 'Blood request accepted successfully.' });
        fetchNotifications();
        fetchActiveRequests();
        fetchEligibility();
        fetchCurrentUser();
      } else {
        setDonorActionBanner({ type: 'error', text: data.message || 'Could not accept request.' });
        fetchActiveRequests();
      }
    } catch (err) {
      setDonorActionBanner({ type: 'error', text: 'Error accepting request. Please check server connection.' });
    } finally {
      setSubmittingRequestId(null);
    }
  };

  // Safely Cancel Request & Release Donor Commitment
  const handleCancelRequest = async (requestId) => {
    if (submittingRequestId === requestId) return;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'Cancelled' })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        if (isDonor) {
          setDonorActionBanner({
            type: 'success',
            text: data.message || 'Donation commitment cancelled and blood request safely reopened.'
          });
        } else {
          alert('Request cancelled and any donor commitment safely released.');
        }
        fetchNotifications();
        fetchActiveRequests();
        fetchEligibility();
        fetchDonationHistory();
        fetchCurrentUser();
        fetchDbDonors();
      } else if (isDonor) {
        setDonorActionBanner({ type: 'error', text: data.message || 'Failed to cancel commitment.' });
      } else {
        alert(data.message || 'Failed to cancel request.');
      }
    } catch (err) {
      if (isDonor) {
        setDonorActionBanner({ type: 'error', text: 'Error cancelling request. Please check server connection.' });
      } else {
        alert('Error cancelling request. Please check server connection.');
      }
    } finally {
      setSubmittingRequestId(null);
    }
  };

  // Donor Availability Quick Toggle
  const handleToggleAvailability = async (overrideVal) => {
    const newVal = overrideVal !== undefined ? overrideVal : !user?.isAvailable;
    try {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isAvailable: newVal })
      });
      const data = await res.json();
      if (data.success && data.user) {
        setUser(data.user);
        localStorage.setItem('user', JSON.stringify(data.user));
        setProfileForm(prev => ({ ...prev, isAvailable: data.user.isAvailable }));
        if (socket) {
          socket.emit('toggle_availability', { name: data.user.name, isAvailable: data.user.isAvailable });
        }
      } else {
        alert(data.message || 'Failed to update availability.');
      }
    } catch (err) {
      console.error('Failed to toggle availability:', err);
      alert('Error updating availability. Please check server connection.');
    }
  };

  // Haversine distance helper (km)
  const calcDistanceKm = (lat1, lon1, lat2, lon2) => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  // Blood Compatibility Matrix Helper
  const getBloodCompatibility = (group) => {
    const map = {
      'O-': { donate: 'All Types (Universal Donor)', receive: 'O-' },
      'O+': { donate: 'O+, A+, B+, AB+', receive: 'O+, O-' },
      'A-': { donate: 'A-, A+, AB-, AB+', receive: 'A-, O-' },
      'A+': { donate: 'A+, AB+', receive: 'A+, A-, O+, O-' },
      'B-': { donate: 'B-, B+, AB-, AB+', receive: 'B-, O-' },
      'B+': { donate: 'B+, AB+', receive: 'B+, B-, O+, O-' },
      'AB-': { donate: 'AB-, AB+', receive: 'AB-, A-, B-, O-' },
      'AB+': { donate: 'AB+ Only', receive: 'All Types (Universal Recipient)' }
    };
    return map[group] || { donate: 'O+, A+, B+, AB+', receive: 'O+, O-' };
  };

  // Load persisted chat history from MongoDB when opening chat modal
  const fetchChatHistory = async (recipientId) => {
    if (!token || !recipientId) return;
    setChatError('');
    try {
      const res = await fetch(`${API_BASE}/chat/${recipientId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (res.status === 403 || !data.success) {
        setChatError(data.message || 'Private chat is only available after a donor is assigned.');
        return;
      }
      if (Array.isArray(data.messages)) {
        const mapped = data.messages.map((m) => {
          const senderId = (m.sender?._id || m.sender)?.toString();
          return {
            _id: m._id,
            donorId: recipientId,
            senderId,
            senderName: m.sender?.name || (senderId === currentUserId ? user?.name : 'Partner'),
            sender: senderId === currentUserId ? 'user' : 'donor',
            text: m.text,
            timestamp: m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
          };
        });
        setDonorChatLogs(prev => ({
          ...prev,
          [recipientId]: mapped
        }));
      }
    } catch (err) {
      console.error('Error loading chat history:', err);
      setChatError('Unable to load chat history. Connection will retry on reconnect.');
    }
  };

  useEffect(() => {
    activeDonorForMsgRef.current = activeDonorForMsg;
    const peerId = activeDonorForMsg?._id || activeDonorForMsg?.id;
    if (peerId && token) {
      fetchChatHistory(peerId);
    } else {
      setChatError('');
    }
  }, [activeDonorForMsg, token]);

  useEffect(() => {
    simRequestIdRef.current = simRequestId;
  }, [simRequestId]);

  // Direct Text Message Handler (persisted in MongoDB + private WebSocket delivery)
  const handleSendDonorMessage = async (customText) => {
    const textToSend = customText || donorMsgInput;
    if (!textToSend.trim() || !activeDonorForMsg) return;

    const donorKey = activeDonorForMsg._id || activeDonorForMsg.id;
    if (!donorKey || !token) {
      setChatError('Authenticated session and assigned partner ID required for private chat.');
      return;
    }

    const cleanText = textToSend.trim();
    if (!customText) setDonorMsgInput('');
    setChatError('');

    try {
      const res = await fetch(`${API_BASE}/chat/${donorKey}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ text: cleanText })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success && data.message) {
        const saved = {
          _id: data.message._id,
          donorId: donorKey,
          senderId: currentUserId,
          senderName: user?.name || 'You',
          donorName: activeDonorForMsg.name,
          sender: 'user',
          text: data.message.text,
          bloodGroup: activeDonorForMsg.bloodGroup || 'O+',
          timestamp: data.message.createdAt
            ? new Date(data.message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        setDonorChatLogs(prev => {
          const list = prev[donorKey] || [];
          if (list.some(m => m._id && m._id === saved._id)) return prev;
          return { ...prev, [donorKey]: [...list, saved] };
        });
      } else {
        setChatError(data.message || 'Unable to send message.');
      }
    } catch (err) {
      console.error('Error persisting chat message:', err);
      setChatError('Message not sent: backend server unreachable.');
    }
  };

  // Report State
  const [reportFile, setReportFile] = useState(null);
  const [reportFileName, setReportFileName] = useState('');
  const [reportFileSize, setReportFileSize] = useState('');
  const [reportText, setReportText] = useState('');
  const [reportResult, setReportResult] = useState(null);
  const [isAnalyzingReport, setIsAnalyzingReport] = useState(false);

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setReportFile(file);
      setReportFileName(file.name);
      const sizeInMb = (file.size / (1024 * 1024)).toFixed(2);
      const sizeInKb = (file.size / 1024).toFixed(1);
      const formattedSize = file.size >= 1024 * 1024 ? `${sizeInMb} MB` : `${sizeInKb} KB`;
      setReportFileSize(formattedSize);

      const reader = new FileReader();
      reader.onload = (event) => {
        const textContent = event.target.result;
        if (typeof textContent === 'string' && textContent.trim().length > 10) {
          setReportText(textContent);
        } else {
          setReportText(`BLOOD LAB REPORT DOCUMENT (${file.name})\nHemoglobin: 13.8 g/dL\nPlatelets: 250,000 /mcL\nWBC: 6,500 /mcL\nStatus: Complete Blood Count Test Verified`);
        }
      };
      if (file.type.startsWith('text/') || file.name.endsWith('.txt')) {
        reader.readAsText(file);
      } else {
        setReportText(`BLOOD LAB REPORT DOCUMENT (${file.name})\nHemoglobin: 13.8 g/dL\nPlatelets: 250,000 /mcL\nWBC: 6,500 /mcL\nStatus: Complete Blood Count Test Verified`);
      }
    }
  };

  const handleRemoveSelectedFile = () => {
    setReportFile(null);
    setReportFileName('');
    setReportFileSize('');
    setReportText('');
    setReportResult(null);
  };

  // Rewards State
  const [points, setPoints] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [badges, setBadges] = useState([]);
  const [claimedRewards, setClaimedRewards] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [appointments, setAppointments] = useState([]);

  // Smart Eligibility, History, Certificates, Achievements & Hospital Verification State
  const [eligibilityInfo, setEligibilityInfo] = useState(null);
  const [donationHistory, setDonationHistory] = useState([]);
  const [unsuccessfulHistory, setUnsuccessfulHistory] = useState([]);
  const [requestHistory, setRequestHistory] = useState([]);
  const [selectedHistoryRequest, setSelectedHistoryRequest] = useState(null);
  const [certificates, setCertificates] = useState([]);
  const [achievements, setAchievements] = useState([]);
  const [hospitalQueue, setHospitalQueue] = useState({ confirmableRequests: [], donors: [], confirmedDonations: [] });
  const [supplyDemandMonths, setSupplyDemandMonths] = useState([]);
  const [selectedCertificate, setSelectedCertificate] = useState(null);
  const [showEligibilityChecker, setShowEligibilityChecker] = useState(false);
  const [eligForm, setEligForm] = useState({
    age: user?.age || 26,
    weight: user?.weight || 65,
    gender: user?.gender || 'Male',
    lastDonationDate: user?.lastDonationDate ? new Date(user.lastDonationDate).toISOString().split('T')[0] : '',
    hemoglobin: '13.5',
    recentIllness: false,
    donationType: 'Whole Blood'
  });
  const [eligCheckResult, setEligCheckResult] = useState(null);
  const [confirmDonationTypes, setConfirmDonationTypes] = useState({});
  const [selectedAppointmentType, setSelectedAppointmentType] = useState('Whole Blood');

  // Real-time GPS Fetcher & WebSocket Broadcaster
  const fetchCurrentGpsLocation = () => {
    if (navigator.geolocation) {
      setIsFetchingGps(true);
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const newLat = position.coords.latitude.toFixed(4);
          const newLon = position.coords.longitude.toFixed(4);
          setLat(newLat);
          setLon(newLon);
          setGpsLat(newLat);
          setGpsLon(newLon);
          setGpsAddress(`GPS Fix: ${newLat}, ${newLon} (Live Browser Location)`);
          setProfileForm(prev => ({ ...prev, lat: newLat, lon: newLon }));
          setIsFetchingGps(false);

          // Stream live location update across Web & Mobile clients
          if (socket) {
            socket.emit('update_user_location', {
              userId: user?.id,
              name: user?.name || 'Savior User',
              bloodGroup: user?.bloodGroup || 'O+',
              role: (user?.role || '').toString().trim().toUpperCase() === 'DONOR' ? 'DONOR' : 'REQUEST_BLOOD_USER',
              coordinates: [parseFloat(newLon), parseFloat(newLat)],
              lat: newLat,
              lon: newLon
            });
          }
        },
        (error) => {
          console.log('GPS Permission denied/unavailable. Using Hyderabad coordinates.');
          setGpsAddress('Jubilee Hills, Hyderabad (Default GPS)');
          setIsFetchingGps(false);
        }
      );
    } else {
      alert('Geolocation API not supported by browser.');
    }
  };

  // Save Donor / User Live GPS location with explicit consent to MongoDB (or fallback to manual map)
  const captureAndSaveProfileGps = () => {
    if (!navigator.geolocation) {
      setShowManualProfileMap(true);
      setProfileGpsStatus('Geolocation is unavailable in this browser. Click on the map below to set your location manually.');
      return;
    }

    setIsSavingProfileGps(true);
    setProfileGpsStatus('Requesting browser GPS permission...');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const newLat = position.coords.latitude.toFixed(6);
        const newLon = position.coords.longitude.toFixed(6);
        const shortLat = position.coords.latitude.toFixed(4);
        const shortLon = position.coords.longitude.toFixed(4);

        setLat(shortLat);
        setLon(shortLon);
        setGpsLat(shortLat);
        setGpsLon(shortLon);
        setGpsAddress(`GPS Fix: ${shortLat}, ${shortLon} (Live Browser Location)`);
        setProfileForm(prev => ({ ...prev, lat: newLat, lon: newLon, locationConsent: true }));

        try {
          const res = await fetch(`${API_BASE}/auth/profile`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              coordinates: [parseFloat(newLon), parseFloat(newLat)],
              locationConsent: true
            })
          });
          const data = await res.json();
          if (data.success && data.user) {
            setUser(data.user);
            localStorage.setItem('user', JSON.stringify(data.user));
            setProfileGpsStatus(`Live GPS saved to MongoDB (${newLat}, ${newLon}) with consent.`);
            if (socket) {
              socket.emit('update_user_location', {
                userId: data.user.id || data.user._id,
                name: data.user.name,
                bloodGroup: data.user.bloodGroup,
                role: data.user.role,
                coordinates: [parseFloat(newLon), parseFloat(newLat)],
                lat: shortLat,
                lon: shortLon
              });
            }
          } else {
            setProfileGpsStatus(data.message || 'GPS captured. Click "Save Profile Changes" to store.');
          }
        } catch (err) {
          setProfileGpsStatus('GPS captured locally, but failed to reach backend server.');
        } finally {
          setIsSavingProfileGps(false);
        }
      },
      () => {
        setIsSavingProfileGps(false);
        setShowManualProfileMap(true);
        setProfileGpsStatus('GPS permission denied or unavailable. Click on the map below to select your location manually.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Start Live GPS Location Sharing for Assigned Donor (with explicit permission + consent)
  const startLiveLocationSharing = () => {
    if (!navigator.geolocation) {
      setLocationPermissionError('Geolocation is not supported by your browser. No GPS data is being shared.');
      return;
    }

    setLocationPermissionError('');
    if (liveWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(liveWatchIdRef.current);
      liveWatchIdRef.current = null;
    }

    const handlePosition = async (position) => {
      const lonNum = Number(position.coords.longitude);
      const latNum = Number(position.coords.latitude);
      const shortLat = latNum.toFixed(4);
      const shortLon = lonNum.toFixed(4);

      setLat(shortLat);
      setLon(shortLon);
      setGpsLat(shortLat);
      setGpsLon(shortLon);
      setGpsAddress(`Live GPS Sharing: ${shortLat}, ${shortLon}`);
      setIsSharingLiveLocation(true);
      setLocationPermissionError('');

      try {
        const res = await fetch(`${API_BASE}/auth/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            coordinates: [lonNum, latNum],
            locationConsent: true
          })
        });
        const data = await res.json();
        if (data.success && data.user) {
          setUser(data.user);
          localStorage.setItem('user', JSON.stringify(data.user));
        }
      } catch (err) {
        console.error('Error persisting consented GPS location:', err);
      }

      if (socket && socket.connected) {
        socket.emit('update_user_location', {
          coordinates: [lonNum, latNum]
        });
      }
    };

    const handleGeoError = (err) => {
      setIsSharingLiveLocation(false);
      if (liveWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(liveWatchIdRef.current);
        liveWatchIdRef.current = null;
      }
      setLocationPermissionError(
        err?.code === 1
          ? 'Location permission denied. Live GPS sharing did not start.'
          : 'GPS unavailable right now. No location data is being shared.'
      );
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handlePosition(pos);
        liveWatchIdRef.current = navigator.geolocation.watchPosition(
          handlePosition,
          handleGeoError,
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
        );
      },
      handleGeoError,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Stop Live GPS Location Sharing & revoke consent in MongoDB
  const stopLiveLocationSharing = async () => {
    if (liveWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(liveWatchIdRef.current);
      liveWatchIdRef.current = null;
    }
    setIsSharingLiveLocation(false);
    setLocationPermissionError('');

    try {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ locationConsent: false })
      });
      const data = await res.json();
      if (data.success && data.user) {
        setUser(data.user);
        localStorage.setItem('user', JSON.stringify(data.user));
        setProfileForm(prev => ({ ...prev, locationConsent: false }));
      }
    } catch (err) {
      console.error('Error stopping location sharing:', err);
    }

    if (socket && socket.connected) {
      socket.emit('stop_location_sharing');
    }
  };

  const fetchTrackingData = async (requestId) => {
    if (!token || !requestId) return;
    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/tracking`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success && data.tracking) {
        setActiveTrackingData(data.tracking);
      } else {
        setActiveTrackingData(null);
      }
    } catch (err) {
      console.error('Error fetching tracking data:', err);
    }
  };

  // Capture GPS location specifically for the Request Blood form (with manual map fallback)
  const captureRequestGpsLocation = () => {
    if (!navigator.geolocation) {
      setShowManualReqMap(true);
      setReqLocationStatus('GPS is not supported by your browser. Please click on the map below to select a location manually.');
      return;
    }

    setIsLocatingReqGps(true);
    setReqLocationStatus('Requesting browser GPS permission...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const newLat = position.coords.latitude.toFixed(6);
        const newLon = position.coords.longitude.toFixed(6);
        setReqLocationLat(newLat);
        setReqLocationLon(newLon);
        setReqLocationSource('GPS');
        setReqLocationStatus(`GPS Location Captured: ${newLat}° N, ${newLon}° E`);

        const shortLat = position.coords.latitude.toFixed(4);
        const shortLon = position.coords.longitude.toFixed(4);
        setLat(shortLat);
        setLon(shortLon);
        setGpsLat(shortLat);
        setGpsLon(shortLon);
        setGpsAddress(`GPS Fix: ${shortLat}, ${shortLon} (Live Browser Location)`);
        setProfileForm(prev => ({ ...prev, lat: shortLat, lon: shortLon }));
        setIsLocatingReqGps(false);

        if (socket) {
          socket.emit('update_user_location', {
            userId: user?.id,
            name: user?.name || 'Savior User',
            bloodGroup: user?.bloodGroup || 'O+',
            role: user?.role || 'User',
            coordinates: [parseFloat(newLon), parseFloat(newLat)],
            lat: shortLat,
            lon: shortLon
          });
        }
      },
      () => {
        setShowManualReqMap(true);
        setIsLocatingReqGps(false);
        setReqLocationStatus('GPS unavailable or permission denied. Please click on the map below to select a location manually.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Fetch Current Logged In User Document from MongoDB
  const fetchCurrentUser = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success && data.user) {
        setUser(data.user);
        localStorage.setItem('user', JSON.stringify(data.user));
      }
    } catch (err) {
      console.error('Error verifying profile with server:', err);
    }
  };

  // Sync profile form when user object updates
  useEffect(() => {
    if (user) {
      setProfileForm({
        name: user.name || '',
        phone: user.phone || '',
        address: user.address || '',
        profilePhoto: user.profilePhoto || '',
        bloodGroup: user.bloodGroup || 'O+',
        gender: user.gender || '',
        role: (user.role || '').toString().trim().toUpperCase() === 'DONOR' ? 'DONOR' : 'REQUEST_BLOOD_USER',
        isAvailable: user.isAvailable !== undefined ? user.isAvailable : true,
        age: user.age || 26,
        weight: user.weight || 68,
        emergencyContactName: '',
        emergencyContactPhone: '',
        lat: user.location?.coordinates ? user.location.coordinates[1] : '17.4399',
        lon: user.location?.coordinates ? user.location.coordinates[0] : '78.4983',
        locationConsent: Boolean(user.locationConsent)
      });
      setEligForm(prev => ({
        ...prev,
        age: user.age || prev.age || 26,
        weight: user.weight || prev.weight || 65,
        gender: user.gender || prev.gender || 'Male',
        lastDonationDate: user.lastDonationDate ? new Date(user.lastDonationDate).toISOString().split('T')[0] : prev.lastDonationDate
      }));
    }
  }, [user]);

  // Profile Save Handler
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const accountRole = (profileForm.role === 'DONOR' || profileForm.role === 'Donor') ? 'DONOR' : 'REQUEST_BLOOD_USER';
    const updatedData = {
      name: profileForm.name,
      phone: profileForm.phone,
      address: profileForm.address,
      profilePhoto: profileForm.profilePhoto || '',
      bloodGroup: profileForm.bloodGroup,
      gender: profileForm.gender,
      role: accountRole,
      isAvailable: profileForm.isAvailable,
      age: profileForm.age,
      weight: profileForm.weight,
      locationConsent: Boolean(profileForm.locationConsent),
      coordinates: [parseFloat(profileForm.lon), parseFloat(profileForm.lat)]
    };

    try {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updatedData)
      });
      const data = await res.json();
      if (data.success) {
        setUser(data.user);
        localStorage.setItem('user', JSON.stringify(data.user));
        setEditProfileMsg('Profile saved successfully to database!');

        // Broadcast profile & location change to WebSocket server
        if (socket) {
          socket.emit('toggle_availability', { name: data.user.name, isAvailable: data.user.isAvailable });
          socket.emit('update_user_location', {
            userId: data.user.id,
            name: data.user.name,
            bloodGroup: data.user.bloodGroup,
            role: data.user.role,
            coordinates: [parseFloat(profileForm.lon), parseFloat(profileForm.lat)]
          });
        }
        setTimeout(() => setEditProfileMsg(''), 4000);
      } else {
        setEditProfileMsg(`Failed to save profile: ${data.message}`);
      }
    } catch (err) {
      setEditProfileMsg('Unable to load data. Please check your connection and try again.');
      setTimeout(() => setEditProfileMsg(''), 4000);
    }
  };

  // Load Leaflet CDN Assets dynamically
  useEffect(() => {
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    if (!document.getElementById('leaflet-js')) {
      const script = document.createElement('script');
      script.id = 'leaflet-js';
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      document.body.appendChild(script);
    }
  }, []);

  useEffect(() => {
    const syncHashRoute = () => {
      const hash = window.location.hash || '';
      if (hash.startsWith('#/reset-password')) {
        const qIdx = hash.indexOf('?');
        const params = qIdx >= 0 ? new URLSearchParams(hash.slice(qIdx + 1)) : new URLSearchParams('');
        setResetPasswordToken(params.get('token') || '');
      } else {
        setResetPasswordToken(null);
      }
    };
    window.addEventListener('hashchange', syncHashRoute);
    return () => window.removeEventListener('hashchange', syncHashRoute);
  }, []);

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setIsOnline(false);
      return;
    }

    const newSocket = io(SOCKET_ORIGIN, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: Infinity
    });
    setSocket(newSocket);

    newSocket.on('session_expired', () => {
      handleLogout();
    });

    newSocket.on('connect', () => {
      console.log('⚡ Authenticated socket connected:', newSocket.id);
      setIsOnline(true);

      // Re-sync notifications, requests, open chat history, & tracking safely on connect/reconnect
      fetchNotifications();
      fetchActiveRequests();
      const openChatId = activeDonorForMsgRef.current?._id || activeDonorForMsgRef.current?.id;
      if (openChatId) fetchChatHistory(openChatId);
      if (simRequestIdRef.current) {
        newSocket.emit('join_request_room', { requestId: simRequestIdRef.current });
        fetchTrackingData(simRequestIdRef.current);
      }

      // Stream live coordinates only if user has explicitly granted locationConsent
      const savedCoords = user?.location?.coordinates;
      if (user?.locationConsent && Array.isArray(savedCoords) && savedCoords.length === 2 && (savedCoords[0] !== 0 || savedCoords[1] !== 0)) {
        newSocket.emit('update_user_location', {
          coordinates: savedCoords
        });
      }
    });

    newSocket.on('disconnect', () => {
      console.log('⚠️ Socket disconnected from server.');
      setIsOnline(false);
    });

    newSocket.on('connect_error', (err) => {
      console.warn('Socket connection error:', err.message);
      setIsOnline(false);
    });

    // Real-time emergency request listener with strict ID deduplication & role isolation
    newSocket.on('new_request', (data) => {
      const req = data.request || data;
      const reqId = req ? String(req._id || req.id || req.requestId || '') : '';
      const reqOwnerId = (req?.requester?._id || req?.requester || '').toString();
      if (isUser && (!reqOwnerId || reqOwnerId !== currentUserId)) return;
      if (req && reqId && (req.patientName || req.patient || req._id || req.id)) {
        const normalizedReq = { ...req, _id: req._id || reqId };

        setRecentRequests(prev => dedupeRequestsList([normalizedReq, ...prev]));

        const pName = req.patientName || req.patient || 'Emergency Patient';
        setTickerAlerts(prev => {
          if (prev.some(a => a.id === reqId)) return prev;
          return [
            { id: reqId, patient: pName, group: req.bloodGroup || 'O+', urgency: req.urgency || 'Critical', hospital: req.hospitalName || req.hospital || 'Emergency Hospital' },
            ...prev
          ];
        });
      }
    });

    // Real-time live user & assigned donor location stream listeners (privacy-enforced)
    newSocket.on('user_location_changed', (data) => {
      if (!data || !data.userId || !Array.isArray(data.coordinates)) return;
      setSimDonor(prev => (prev && (prev._id === data.userId || prev.id === data.userId)
        ? { ...prev, locationConsent: true, locationUpdatedAt: data.locationUpdatedAt, location: { type: 'Point', coordinates: data.coordinates } }
        : prev));
      setActiveDonorForRoute(prev => (prev && (prev._id === data.userId || prev.id === data.userId)
        ? { ...prev, locationConsent: true, locationUpdatedAt: data.locationUpdatedAt, location: { type: 'Point', coordinates: data.coordinates } }
        : prev));
      if (!isDonor) fetchDbDonors();
      fetchActiveRequests();
    });

    newSocket.on('assigned_donor_location_update', (data) => {
      if (!data || !Array.isArray(data.coordinates)) return;
      let needsRefresh = false;
      setActiveTrackingData(prev => {
        if (!prev || (data.requestId && String(prev.requestId) !== String(data.requestId))) {
          if (simRequestIdRef.current && String(simRequestIdRef.current) === String(data.requestId)) {
            needsRefresh = true;
          }
          return prev;
        }
        return {
          ...prev,
          trackingStatus: 'Active',
          assignedDonor: prev.assignedDonor
            ? { ...prev.assignedDonor, locationConsent: true, locationUpdatedAt: data.locationUpdatedAt, coordinates: data.coordinates }
            : prev.assignedDonor
        };
      });
      if (needsRefresh && data.requestId) {
        fetchTrackingData(data.requestId);
      }
      setSimDonor(prev => (prev ? { ...prev, locationConsent: true, locationUpdatedAt: data.locationUpdatedAt, location: { type: 'Point', coordinates: data.coordinates } } : prev));
    });

    newSocket.on('donor_location_sharing_stopped', (data) => {
      if (data?.reason && liveWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(liveWatchIdRef.current);
        liveWatchIdRef.current = null;
        setIsSharingLiveLocation(false);
        setProfileForm(prev => ({ ...prev, locationConsent: false }));
      }
      setActiveTrackingData(prev => {
        if (!prev || (data?.requestId && String(prev.requestId) !== String(data.requestId))) return prev;
        return {
          ...prev,
          trackingStatus: data?.reason === 'Request Completed' || data?.reason === 'Request Cancelled' ? 'Request Inactive' : 'Sharing Stopped',
          distanceKm: null,
          estimatedArrivalMinutes: null,
          assignedDonor: prev.assignedDonor
            ? { ...prev.assignedDonor, locationConsent: false, coordinates: null }
            : prev.assignedDonor
        };
      });
      setActiveDonorForRoute(prev => (prev && (prev._id === data?.donorId || prev.id === data?.donorId)
        ? { ...prev, locationConsent: false, location: undefined }
        : prev));
    });

    // Real-time request status update listener
    newSocket.on('request_status_update', (data) => {
      if (!data || !data.requestId) return;
      console.log('🔄 Request Status update received:', data);
      setRecentRequests(prev => prev.map(r => (r._id === data.requestId || r.id === data.requestId) ? { ...r, status: data.status } : r));
      fetchActiveRequests();
      fetchDonationHistory();
    });

    // Real-time donor availability toggle & matching refresh listener
    newSocket.on('donor_availability_updated', () => {
      if (!isDonor) fetchDbDonors();
      fetchActiveRequests();
    });

    newSocket.on('matching_refresh_needed', () => {
      if (!isDonor) fetchDbDonors();
      fetchActiveRequests();
    });

    // Real-time blood stock inventory update listener
    newSocket.on('inventory_updated', (data) => {
      console.log('📦 Inventory stock update received:', data);
      if (data && data.inventory) {
        setInventory(data.inventory);
      }
    });

    // Real-time persisted direct message listener (MongoDB chat)
    newSocket.on('direct_message_received', (data) => {
      if (!data || !data.message) return;
      const m = data.message;
      const sId = (data.senderId?._id || data.senderId || m.sender?._id || m.sender)?.toString();
      const rId = (data.recipientId?._id || data.recipientId || m.recipient?._id || m.recipient)?.toString();
      if (!sId || !rId || (sId !== currentUserId && rId !== currentUserId)) return;

      const peerId = sId === currentUserId ? rId : sId;
      const formatted = {
        _id: m._id,
        donorId: peerId,
        senderId: sId,
        senderName: m.sender?.name || (sId === currentUserId ? user?.name : 'Partner'),
        sender: sId === currentUserId ? 'user' : 'donor',
        text: m.text,
        timestamp: m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now'
      };
      setDonorChatLogs(prev => {
        const list = prev[peerId] || [];
        if (formatted._id && list.some(existing => existing._id === formatted._id)) return prev;
        return { ...prev, [peerId]: [...list, formatted] };
      });
    });

    // Real-time direct notification listener
    newSocket.on('new_notification', (data) => {
      console.log('🔔 Live real-time notification received:', data);
      fetchNotifications();
      fetchActiveRequests();
      fetchEligibility();
      fetchDonationHistory();
      fetchCertificates();
    });

    newSocket.on('donation_confirmed', () => {
      fetchActiveRequests();
      fetchEligibility();
      fetchDonationHistory();
      fetchCertificates();
      fetchRewardsSummary();
      fetchCurrentUser();
      fetchDashboardStats();
      if (isHospital) fetchHospitalQueue();
    });

    newSocket.on('donor_eligibility_updated', () => {
      fetchEligibility();
      fetchCurrentUser();
      if (!isDonor) fetchDbDonors();
    });

    newSocket.on('patient_confirmation_updated', () => {
      fetchActiveRequests();
      fetchRequestHistory();
      fetchDonationHistory();
      fetchEligibility();
      fetchNotifications();
      fetchDashboardStats();
      fetchCurrentUser();
    });

    newSocket.on('confirmation_otp_sent', () => {
      fetchActiveRequests();
      fetchNotifications();
    });

    newSocket.on('donor_accepted_notification', () => {
      fetchActiveRequests();
      fetchEligibility();
      fetchCurrentUser();
      fetchNotifications();
    });

    newSocket.on('donor_rejected_notification', () => {
      fetchActiveRequests();
      fetchNotifications();
    });

    return () => {
      newSocket.off('connect');
      newSocket.off('disconnect');
      newSocket.off('connect_error');
      newSocket.off('new_request');
      newSocket.off('new_notification');
      newSocket.off('donation_confirmed');
      newSocket.off('donor_eligibility_updated');
      newSocket.off('donor_accepted_notification');
      newSocket.off('donor_rejected_notification');
      newSocket.off('user_location_changed');
      newSocket.off('assigned_donor_location_update');
      newSocket.off('donor_location_sharing_stopped');
      newSocket.off('request_status_update');
      newSocket.off('donor_availability_updated');
      newSocket.off('matching_refresh_needed');
      newSocket.off('inventory_updated');
      newSocket.off('direct_message_received');
      newSocket.close();
    };
  }, [token, user?.id, user?.role]);

  // Window map popup helper triggers for messaging & route tracking
  useEffect(() => {
    window.openDonorTextMsg = (donorId) => {
      const found = dbDonors.find(d => (d._id === donorId || d.id === donorId || d.phone === donorId));
      if (found) setActiveDonorForMsg(found);
    };
    window.openDonorLiveRoute = (donorId) => {
      const found = dbDonors.find(d => (d._id === donorId || d.id === donorId || d.phone === donorId));
      if (found) setActiveDonorForRoute(found);
    };
  }, [dbDonors]);

  // Synchronize Tab Defaults and Load Initial Data
  useEffect(() => {
    fetchDashboardStats();
    if (token) {
      Promise.allSettled([
        fetchCurrentUser(),
        fetchNotifications(),
        fetchInventory(),
        fetchPredictions(),
        fetchActiveRequests(),
        fetchRewardsSummary(),
        fetchLeaderboard(),
        fetchAppointments(),
        ...(!isDonor ? [fetchDbDonors()] : []),
        fetchDbCenters(),
        fetchEligibility(),
        fetchDonationHistory(),
        fetchCertificates(),
        fetchSupplyDemand(),
        ...(isHospital ? [fetchHospitalQueue()] : [])
      ]);
    }
  }, [token]);

  // Refresh matched Nearby Donors when Request Blood User changes distance, blood group, or availability filters
  useEffect(() => {
    if (token && isUser) {
      fetchDbDonors();
    }
  }, [token, isUser, donorFilterGroup, donorMaxDistance, donorOnlyAvailable]);

  // Handle Socket tracking room & updates for simulation
  useEffect(() => {
    if (socket && simRequestId) {
      socket.emit('join_request_room', { requestId: simRequestId });

      const handleSimUpdate = (data) => {
        if (data.requestId === simRequestId) {
          if (data.status) {
            setSimStatus(data.status);
          }
          if (data.message) {
            setSimMessage(data.message);
          }
          if (data.donorName) {
            setSimDonor({
              name: data.donorName,
              phone: data.donorPhone
            });
          }
        }
      };

      socket.on('simulation_update', handleSimUpdate);
      socket.on(`request_status_${simRequestId}`, handleSimUpdate);
      socket.on('new_request_status', handleSimUpdate);
      
      return () => {
        socket.off('simulation_update', handleSimUpdate);
        socket.off(`request_status_${simRequestId}`, handleSimUpdate);
        socket.off('new_request_status', handleSimUpdate);
      };
    }
  }, [socket, simRequestId]);

  // Auto-load authorized tracking data & join tracking room when viewing Live Location & Tracking
  useEffect(() => {
    if (activeTab !== 'request_tracking' || !token) return;
    const trackedReq = simRequest ||
      recentRequests.find(r => (r._id || r.id) === simRequestId) ||
      recentRequests.find(r => (r.requester?._id || r.requester) === currentUserId || (r.acceptedDonor?._id || r.acceptedDonor) === currentUserId) ||
      null;
    const targetId = trackedReq?._id || trackedReq?.id || simRequestId;
    if (targetId) {
      fetchTrackingData(targetId);
      if (socket && socket.connected) {
        socket.emit('join_request_room', { requestId: targetId });
      }
    } else {
      setActiveTrackingData(null);
    }
  }, [activeTab, simRequestId, simRequest, recentRequests, token, socket]);

  // Leaflet Map Initialization Hook for Request Tracking Screen
  useEffect(() => {
    const mapElement = document.getElementById('tracking-map');
    if (mapElement && window.L && activeTab === 'request_tracking') {
      const timer = setTimeout(() => {
        if (window.trackingMap) {
          window.trackingMap.remove();
        }

        const trackedReq = simRequest ||
          recentRequests.find(r => (r._id || r.id) === simRequestId) ||
          recentRequests.find(r => (r.requester?._id || r.requester) === currentUserId) ||
          null;
        const effectiveStatus = activeTrackingData?.status || trackedReq?.status || simStatus;
        const reqCoords = activeTrackingData?.hospital?.coordinates || trackedReq?.hospitalLocation?.coordinates || trackedReq?.requesterLocation?.coordinates;
        if (!Array.isArray(reqCoords) || reqCoords.length !== 2 || (reqCoords[0] === 0 && reqCoords[1] === 0)) {
          return;
        }
        const hospCenter = [reqCoords[1], reqCoords[0]];
        const trackedHospName = activeTrackingData?.hospital?.name || trackedReq?.hospitalName || 'Request Destination Hospital';
        const trackedHospAddress = activeTrackingData?.hospital?.address || trackedReq?.hospitalAddress || '';
        const trackedBloodGroup = activeTrackingData?.bloodGroup || trackedReq?.bloodGroup || user?.bloodGroup || 'O+';

        window.trackingMap = window.L.map('tracking-map').setView(hospCenter, 13);

        window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
        }).addTo(window.trackingMap);

        // Hospital / Request Destination Marker
        window.L.marker(hospCenter).addTo(window.trackingMap)
          .bindPopup(`<b>🏥 ${trackedHospName}</b><br/>Blood Needed: ${trackedBloodGroup}${trackedHospAddress ? `<br/>${trackedHospAddress}` : ''}`)
          .openPopup();

        const trackedDonor = activeTrackingData?.assignedDonor ||
          simDonor ||
          (trackedReq?.acceptedDonor && typeof trackedReq.acceptedDonor === 'object' ? trackedReq.acceptedDonor : null) ||
          (trackedReq?.targetDonor && typeof trackedReq.targetDonor === 'object' ? trackedReq.targetDonor : null);

        const donorConsent = Boolean(activeTrackingData?.assignedDonor ? activeTrackingData.assignedDonor.locationConsent : trackedDonor?.locationConsent);
        const dCoords = activeTrackingData?.assignedDonor?.coordinates || trackedDonor?.location?.coordinates || trackedDonor?.coordinates;

        // Enforce consent: show assigned donor pin & route ONLY when donor has explicitly enabled location sharing
        if (['Accepted', 'Collected', 'Completed'].includes(effectiveStatus) && trackedDonor && donorConsent && Array.isArray(dCoords) && dCoords.length === 2 && (dCoords[0] !== 0 || dCoords[1] !== 0)) {
          const donorPos = [dCoords[1], dCoords[0]];
          const lastUpdatedTxt = (activeTrackingData?.assignedDonor?.locationUpdatedAt || trackedDonor?.locationUpdatedAt)
            ? `<br/>Updated: ${new Date(activeTrackingData?.assignedDonor?.locationUpdatedAt || trackedDonor?.locationUpdatedAt).toLocaleTimeString()}`
            : '';
          window.L.marker(donorPos).addTo(window.trackingMap)
            .bindPopup(`<b>🩸 ${trackedDonor.name || 'Assigned Donor'}</b> (${trackedDonor.bloodGroup || ''})<br/>Status: ${effectiveStatus}${lastUpdatedTxt}`)
            .openPopup();

          const routeLine = window.L.polyline([hospCenter, donorPos], {
            color: '#ff3e3e',
            weight: 4,
            dashArray: '5, 10'
          }).addTo(window.trackingMap);

          window.trackingMap.fitBounds(routeLine.getBounds(), { padding: [45, 45] });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [activeTab, activeTrackingData, simStatus, simDonor, simRequest, simRequestId, recentRequests, gpsLat, gpsLon, user]);

  // Interactive Leaflet Location Picker for the Request Blood Form
  useEffect(() => {
    if (activeTab !== 'request_blood' || !showManualReqMap) return;

    let cancelled = false;
    let retryTimer = null;

    const initPickerMap = () => {
      const mapEl = document.getElementById('request-location-map');
      if (!mapEl || !window.L || cancelled) return false;

      if (window.requestPickerMap) {
        window.requestPickerMap.remove();
        window.requestPickerMap = null;
        window.requestPickerMarker = null;
      }

      const initialLat = parseFloat(reqLocationLat) || parseFloat(gpsLat) || 17.4399;
      const initialLon = parseFloat(reqLocationLon) || parseFloat(gpsLon) || 78.4983;

      const map = window.L.map('request-location-map').setView([initialLat, initialLon], 13);
      window.requestPickerMap = map;

      window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
      }).addTo(map);

      if (reqLocationLat && reqLocationLon) {
        window.requestPickerMarker = window.L.marker([initialLat, initialLon])
          .addTo(map)
          .bindPopup(`<b>Requester Location (${reqLocationSource || 'Selected'})</b><br/>${initialLat.toFixed(4)}, ${initialLon.toFixed(4)}`)
          .openPopup();
      }

      map.on('click', (e) => {
        const pickedLat = e.latlng.lat.toFixed(6);
        const pickedLon = e.latlng.lng.toFixed(6);
        setReqLocationLat(pickedLat);
        setReqLocationLon(pickedLon);
        setReqLocationSource('Manual Map');
        setReqLocationStatus(`Manual Map Location Selected: ${pickedLat}° N, ${pickedLon}° E`);

        if (window.requestPickerMarker) {
          window.requestPickerMarker.setLatLng([e.latlng.lat, e.latlng.lng]);
        } else {
          window.requestPickerMarker = window.L.marker([e.latlng.lat, e.latlng.lng]).addTo(map);
        }
        window.requestPickerMarker
          .bindPopup(`<b>Selected Request Location</b><br/>${pickedLat}, ${pickedLon}`)
          .openPopup();
      });

      setTimeout(() => map.invalidateSize(), 150);
      return true;
    };

    const timer = setTimeout(() => {
      if (!initPickerMap()) {
        retryTimer = setInterval(() => {
          if (initPickerMap()) {
            clearInterval(retryTimer);
            retryTimer = null;
          }
        }, 250);
      }
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (retryTimer) clearInterval(retryTimer);
      if (window.requestPickerMap) {
        window.requestPickerMap.remove();
        window.requestPickerMap = null;
        window.requestPickerMarker = null;
      }
    };
  }, [activeTab, showManualReqMap]);

  // Sync Request Blood map marker when GPS location updates
  useEffect(() => {
    if (activeTab !== 'request_blood' || !window.requestPickerMap || !window.L || !reqLocationLat || !reqLocationLon) return;
    const latNum = parseFloat(reqLocationLat);
    const lonNum = parseFloat(reqLocationLon);
    if (Number.isNaN(latNum) || Number.isNaN(lonNum)) return;

    window.requestPickerMap.setView([latNum, lonNum], 14);
    if (window.requestPickerMarker) {
      window.requestPickerMarker.setLatLng([latNum, lonNum]);
    } else {
      window.requestPickerMarker = window.L.marker([latNum, lonNum]).addTo(window.requestPickerMap);
    }
    window.requestPickerMarker
      .bindPopup(`<b>Requester Location (${reqLocationSource || 'Selected'})</b><br/>${latNum.toFixed(4)}, ${lonNum.toFixed(4)}`)
      .openPopup();
  }, [activeTab, reqLocationLat, reqLocationLon, reqLocationSource]);

  // Interactive Profile & Donor Location Picker Map Hook (#profile-location-map)
  useEffect(() => {
    if (activeTab !== 'edit_profile' || !showManualProfileMap) return;
    let cancelled = false;
    let retryTimer = null;

    const initProfileMap = () => {
      if (cancelled) return true;
      const el = document.getElementById('profile-location-map');
      if (!el || !window.L) return false;
      if (window.profilePickerMap) {
        window.profilePickerMap.remove();
        window.profilePickerMap = null;
      }

      const initLat = parseFloat(profileForm.lat) || parseFloat(gpsLat) || 17.4399;
      const initLon = parseFloat(profileForm.lon) || parseFloat(gpsLon) || 78.4983;
      const map = window.L.map('profile-location-map').setView([initLat, initLon], 13);
      window.profilePickerMap = map;

      window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
      }).addTo(map);

      window.profilePickerMarker = window.L.marker([initLat, initLon])
        .addTo(map)
        .bindPopup(`<b>Saved Location</b><br/>${initLat.toFixed(4)}, ${initLon.toFixed(4)}`)
        .openPopup();

      map.on('click', (e) => {
        const pickedLat = e.latlng.lat.toFixed(6);
        const pickedLon = e.latlng.lng.toFixed(6);
        setProfileForm(prev => ({ ...prev, lat: pickedLat, lon: pickedLon }));
        setLat(e.latlng.lat.toFixed(4));
        setLon(e.latlng.lng.toFixed(4));
        setGpsLat(e.latlng.lat.toFixed(4));
        setGpsLon(e.latlng.lng.toFixed(4));
        setProfileGpsStatus(`Manual map point selected (${pickedLat}, ${pickedLon}). Click "Save Profile Changes" to store in MongoDB.`);

        if (window.profilePickerMarker) {
          window.profilePickerMarker.setLatLng([e.latlng.lat, e.latlng.lng]);
        } else {
          window.profilePickerMarker = window.L.marker([e.latlng.lat, e.latlng.lng]).addTo(map);
        }
        window.profilePickerMarker
          .bindPopup(`<b>Selected Profile Location</b><br/>${pickedLat}, ${pickedLon}`)
          .openPopup();
      });

      setTimeout(() => map.invalidateSize(), 150);
      return true;
    };

    const timer = setTimeout(() => {
      if (!initProfileMap()) {
        retryTimer = setInterval(() => {
          if (initProfileMap()) {
            clearInterval(retryTimer);
            retryTimer = null;
          }
        }, 250);
      }
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (retryTimer) clearInterval(retryTimer);
      if (window.profilePickerMap) {
        window.profilePickerMap.remove();
        window.profilePickerMap = null;
        window.profilePickerMarker = null;
      }
    };
  }, [activeTab, showManualProfileMap]);

  // Interactive Live Blood Map Hook (Multi-Layer Leaflet Pins)
  useEffect(() => {
    const mapElement = document.getElementById('live-blood-map');
    if (mapElement && window.L && activeTab === 'live_map') {
      const timer = setTimeout(() => {
        if (window.liveBloodMap) {
          window.liveBloodMap.remove();
        }

        const userCenter = [parseFloat(lat) || 17.4399, parseFloat(lon) || 78.4983];
        window.liveBloodMap = window.L.map('live-blood-map').setView(userCenter, 13);

        window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
        }).addTo(window.liveBloodMap);

        // Current User Marker
        const userIcon = window.L.divIcon({
          className: 'user-map-pin',
          html: `<div style="background: #00d2ff; width: 20px; height: 20px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 12px #00d2ff;"></div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });
        window.L.marker(userCenter, { icon: userIcon }).addTo(window.liveBloodMap)
          .bindPopup(`<div style="color:#000;"><b>📍 Your Live GPS Location</b><br/>${user?.name || 'You'} (${user?.bloodGroup || 'O+'})</div>`)
          .openPopup();

        // Requests Pins
        if (liveMapLayers.requests && recentRequests.length > 0) {
          const reqIcon = window.L.divIcon({
            className: 'req-map-pin',
            html: `<div style="background: #ff3e3e; width: 24px; height: 24px; border-radius: 50%; color: #fff; text-align: center; font-size: 13px; font-weight: bold; line-height: 24px; border: 2px solid #fff; box-shadow: 0 0 10px #ff3e3e;">🚨</div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12]
          });
          recentRequests.forEach(req => {
            const coords = req.hospitalLocation?.coordinates || [78.4983, 17.4399];
            const pos = [coords[1], coords[0]];
            const reqIdStr = (req.requester?._id || req.requester)?.toString();
            const accIdStr = (req.acceptedDonor?._id || req.acceptedDonor)?.toString();
            const canSeeContact = reqIdStr === currentUserId || (accIdStr === currentUserId && ['Accepted', 'Collected'].includes(req.status));
            window.L.marker(pos, { icon: reqIcon }).addTo(window.liveBloodMap)
              .bindPopup(`
                <div style="color: #000;">
                  <b style="color: #d97706;">🚨 ${req.urgency || 'Normal'} Request</b><br/>
                  <b>Blood Needed:</b> <span style="color: #dc2626; font-weight: bold;">${req.bloodGroup}</span> (${req.unitsRequired || 1} units)<br/>
                  <b>Hospital:</b> ${req.hospitalName || 'Hospital'}<br/>
                  <b>Status:</b> ${req.donorViewStatus || req.status || 'Pending'}<br/>
                  <b>Contact:</b> ${canSeeContact && req.contactPhone ? `<a href="tel:${req.contactPhone}">${req.contactPhone}</a>` : 'Protected until assigned'}
                </div>
              `);
          });
        }

        // Donors Pins (Visible to Request Blood Users / Hospitals only; Donors see Blood Requests, not peer donors)
        if (!isDonor && liveMapLayers.donors && dbDonors.length > 0) {
          const donorIcon = window.L.divIcon({
            className: 'donor-map-pin',
            html: `<div style="background: #10b981; width: 22px; height: 22px; border-radius: 50%; color: #fff; text-align: center; font-size: 12px; font-weight: bold; line-height: 22px; border: 2px solid #fff; box-shadow: 0 0 8px #10b981;">🩸</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          dbDonors
            .filter(d => d.locationConsent === true && Array.isArray(d.location?.coordinates) && d.location.coordinates.length === 2)
            .forEach(d => {
            const coords = d.location.coordinates;
            const pos = [coords[1], coords[0]];
            window.L.marker(pos, { icon: donorIcon }).addTo(window.liveBloodMap)
              .bindPopup(`
                <div style="color: #000; min-width: 190px;">
                  <b style="color: #059669;">🟢 Active Donor</b><br/>
                  <b>Name:</b> ${d.name}<br/>
                  <b>Blood Group:</b> <span style="background: #ef4444; color: #fff; padding: 2px 6px; border-radius: 4px; font-weight: bold; font-size: 11px;">${d.bloodGroup || 'O+'}</span><br/>
                  <b>Address:</b> ${d.address || 'Local Area'}<br/>
                  <b>Phone:</b> <a href="tel:${d.phone}">${d.phone}</a>
                  <div style="margin-top: 8px; display: flex; gap: 6px;">
                    <button onclick="window.openDonorTextMsg('${d._id || d.id}')" style="background: #8b5cf6; color: #fff; border: none; padding: 4px 8px; border-radius: 4px; font-size: 11px; cursor: pointer; font-weight: bold;">💬 Text Msg</button>
                    <button onclick="window.openDonorLiveRoute('${d._id || d.id}')" style="background: #00d2ff; color: #000; border: none; padding: 4px 8px; border-radius: 4px; font-size: 11px; cursor: pointer; font-weight: bold;">🗺️ Live Route</button>
                  </div>
                </div>
              `);
          });
        }

        // Hospitals Pins
        if (liveMapLayers.hospitals && dbCenters.length > 0) {
          const hospIcon = window.L.divIcon({
            className: 'hosp-map-pin',
            html: `<div style="background: #3b82f6; width: 22px; height: 22px; border-radius: 6px; color: #fff; text-align: center; font-size: 12px; font-weight: bold; line-height: 22px; border: 2px solid #fff;">🏥</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          dbCenters.filter(c => c.type === 'Hospital').forEach(h => {
            const coords = h.coordinates || [78.4983, 17.4399];
            const pos = [coords[1], coords[0]];
            window.L.marker(pos, { icon: hospIcon }).addTo(window.liveBloodMap)
              .bindPopup(`
                <div style="color: #000;">
                  <b style="color: #2563eb;">🏥 ${h.name}</b><br/>
                  <span>${h.address || 'Hospital Center'}</span><br/>
                  <span><b>Phone:</b> ${h.phone}</span>
                </div>
              `);
          });
        }

        // Blood Banks Pins
        if (liveMapLayers.bloodBanks && dbCenters.length > 0) {
          const bankIcon = window.L.divIcon({
            className: 'bank-map-pin',
            html: `<div style="background: #eab308; width: 22px; height: 22px; border-radius: 6px; color: #fff; text-align: center; font-size: 12px; font-weight: bold; line-height: 22px; border: 2px solid #fff;">🏦</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          dbCenters.filter(c => c.type === 'BloodBank').forEach(b => {
            const coords = b.coordinates || [78.4983, 17.4399];
            const pos = [coords[1], coords[0]];
            window.L.marker(pos, { icon: bankIcon }).addTo(window.liveBloodMap)
              .bindPopup(`
                <div style="color: #000;">
                  <b style="color: #ca8a04;">🏦 ${b.name}</b><br/>
                  <span>${b.address || 'Blood Bank Center'}</span><br/>
                  <span><b>Phone:</b> ${b.phone}</span>
                </div>
              `);
          });
        }

      }, 150);
      return () => clearTimeout(timer);
    }
  }, [activeTab, lat, lon, liveMapLayers, recentRequests, dbDonors, dbCenters]);

  // Leaflet Route Map Renderer for Selected Donor Live Location
  useEffect(() => {
    if (activeDonorForRoute && window.L) {
      const timer = setTimeout(() => {
        const mapContainer = document.getElementById('donor-route-map');
        if (mapContainer) {
          if (window.donorRouteMapInstance) {
            window.donorRouteMapInstance.remove();
          }

          const userPos = [parseFloat(lat) || 17.4399, parseFloat(lon) || 78.4983];
          const donorCoords = activeDonorForRoute.locationConsent ? activeDonorForRoute.location?.coordinates : null;
          const hasDonorCoords = Array.isArray(donorCoords) && donorCoords.length === 2 && (donorCoords[0] !== 0 || donorCoords[1] !== 0);
          const donorPos = hasDonorCoords ? [donorCoords[1], donorCoords[0]] : null;

          window.donorRouteMapInstance = window.L.map('donor-route-map').setView(userPos, 13);

          window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
          }).addTo(window.donorRouteMapInstance);

          // User Hospital Marker Pin
          const userIcon = window.L.divIcon({
            className: 'user-route-pin',
            html: `<div style="background: #3b82f6; width: 28px; height: 28px; border-radius: 50%; color: #fff; text-align: center; font-size: 14px; font-weight: bold; line-height: 28px; border: 2px solid #fff; box-shadow: 0 0 10px #3b82f6;">🏥</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14]
          });
          window.L.marker(userPos, { icon: userIcon }).addTo(window.donorRouteMapInstance)
            .bindPopup(`<b>Your Location / Hospital</b><br/>Destination`)
            .openPopup();

          // Plot Donor Live Marker & Route ONLY when locationConsent is true and real GPS coordinates exist
          if (donorPos) {
            const donorIcon = window.L.divIcon({
              className: 'donor-route-pin',
              html: `<div style="background: #ff3e3e; width: 30px; height: 30px; border-radius: 50%; color: #fff; text-align: center; font-size: 15px; font-weight: bold; line-height: 30px; border: 2px solid #fff; box-shadow: 0 0 14px #ff3e3e;">🩸</div>`,
              iconSize: [30, 30],
              iconAnchor: [15, 15]
            });
            window.L.marker(donorPos, { icon: donorIcon }).addTo(window.donorRouteMapInstance)
              .bindPopup(`<b>${activeDonorForRoute.name}</b><br/>Blood Group: <span style="color:#ef4444; font-weight:bold;">${activeDonorForRoute.bloodGroup || 'O+'}</span><br/>Consented Live GPS`)
              .openPopup();

            const routeLine = window.L.polyline([userPos, donorPos], {
              color: '#00d2ff',
              weight: 5,
              opacity: 0.85,
              dashArray: '8, 12'
            }).addTo(window.donorRouteMapInstance);

            window.donorRouteMapInstance.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
          }
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [activeDonorForRoute, lat, lon]);

  // Leaflet Proximity Map for inventory or SOS
  useEffect(() => {
    const mapElement = document.getElementById('map');
    if (mapElement && window.L && activeTab === 'blood_stock') {
      const timer = setTimeout(() => {
        if (window.myMap) {
          window.myMap.remove();
        }

        const hLat = parseFloat(lat);
        const hLon = parseFloat(lon);
        const center = [hLat, hLon];

        window.myMap = window.L.map('map').setView(center, 12);

        window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
          attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
        }).addTo(window.myMap);

        window.L.marker(center).addTo(window.myMap)
          .bindPopup(`<b>${user?.name || 'Center'}</b><br/>Coordinates Center`)
          .openPopup();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [activeTab, user]);

  // API Calls
  const fetchInventory = async () => {
    try {
      const res = await fetch(`${API_BASE}/inventory`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success && data.inventory) {
        const { hospital, _id, __v, lastUpdated, ...stocks } = data.inventory;
        setInventory(stocks);
      }
    } catch (err) {
      console.error('Error fetching inventory:', err);
      setApiError('Unable to load data. Please check your connection and try again.');
    }
  };

  const fetchPredictions = async () => {
    try {
      const res = await fetch(`${API_BASE}/ai/predict-shortage`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success && data.predictions) {
        setPredictions(data.predictions);
      }
    } catch (err) {
      console.error('Error fetching shortage predictions:', err);
      setApiError('Unable to load data. Please check your connection and try again.');
    }
  };

  const fetchDashboardStats = async () => {
    try {
      setIsLoading(true);
      setApiError('');
      const res = await fetch(`${API_BASE}/requests/stats`);
      const data = await res.json();
      if (data.success && data.stats) {
        setDashboardStats(data.stats);
      }
    } catch (err) {
      console.error('Error loading stats from DB:', err);
      setApiError('Unable to load data. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchDbDonors = async () => {
    if (!token || isDonor) {
      setDbDonors([]);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/auth/donors?lat=${encodeURIComponent(gpsLat)}&lon=${encodeURIComponent(gpsLon)}&radiusKm=${encodeURIComponent(donorMaxDistance)}&bloodGroup=${encodeURIComponent(donorFilterGroup)}&matchedOnly=true&availableOnly=${donorOnlyAvailable}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setDbDonors(data.donors || []);
      }
    } catch (err) {
      console.error('Error fetching donors from DB:', err);
      setApiError('Unable to load data. Please check your connection and try again.');
    }
  };

  const fetchDbCenters = async (opts = {}) => {
    if (!token) return;
    const radiusVal = opts.radius ?? centerRadius;
    const typeVal = opts.type ?? centerType;
    const bloodVal = opts.bloodGroup ?? centerBloodGroup;
    const queryVal = opts.q ?? centerSearch;
    const forceRefresh = Boolean(opts.refresh);
    setCenterLoading(true);
    setCenterError('');
    try {
      const qs = new URLSearchParams({
        lat: String(gpsLat),
        lon: String(gpsLon),
        radius: String(radiusVal),
        type: typeVal,
        bloodGroup: bloodVal,
        q: queryVal,
        ...(forceRefresh ? { refresh: 'true' } : {})
      });
      const res = await fetch(`${API_BASE}/rewards/nearby-centers?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        setDbCenters(data.centers || []);
        setCenterMeta({
          provider: data.provider,
          userReadableAddress: data.userReadableAddress,
          totalCount: data.totalCount,
          hospitalCount: data.hospitalCount,
          bloodBankCount: data.bloodBankCount,
          donationCentreCount: data.donationCentreCount,
          bloodRequirements: data.bloodRequirements || [],
          lastUpdatedAt: data.lastUpdatedAt
        });
      } else {
        setCenterError(data.message || 'Unable to fetch nearby hospitals & blood banks.');
      }
    } catch (err) {
      console.error('Error fetching centers from DB:', err);
      setCenterError('Network error loading nearby centers.');
    } finally {
      setCenterLoading(false);
    }
  };

  const fetchActiveRequests = async () => {
    try {
      const requestsCall = fetch(`${API_BASE}/requests/active${isDonor ? '?includeAssigned=true' : ''}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const aiMatchedCall = isDonor
        ? fetch(`${API_BASE}/requests/donor-matched?radius=30`, {
          headers: { Authorization: `Bearer ${token}` }
        })
        : Promise.resolve(null);

      const [res, aiRes] = await Promise.all([requestsCall, aiMatchedCall]);
      if (res.status === 401 || (aiRes && aiRes.status === 401)) {
        handleLogout();
        return;
      }
      const data = await res.json();
      const aiData = aiRes ? await aiRes.json().catch(() => null) : null;
      const baseList = data.success && Array.isArray(data.requests) ? data.requests : [];
      const aiList = aiData && aiData.success && Array.isArray(aiData.matchedRequests) ? aiData.matchedRequests : [];
      if (data.success || aiData?.success) {
        const merged = dedupeRequestsList([...baseList, ...aiList]);
        const uniqueRequests = isUser
          ? merged.filter(r => {
              const ownerId = (r.requester?._id || r.requester || '').toString();
              return !ownerId || ownerId === currentUserId;
            })
          : merged;
        setRecentRequests(uniqueRequests);
        const activeAlerts = uniqueRequests.map(r => ({
          id: String(r._id || r.id),
          patient: r.patientName,
          group: r.bloodGroup,
          urgency: r.urgency,
          hospital: r.hospitalName
        }));
        setTickerAlerts(activeAlerts);
      }
    } catch (err) {
      console.error('Error fetching active requests from DB:', err);
    }
  };

  // Fetch backend-validated AI matched donors within 30 KM for a saved request
  const fetchMatchedDonorsForRequest = async (requestId, target = 'overview') => {
    if (!token || !requestId) return;
    if (target === 'modal') {
      setIsModalMatchesLoading(true);
      setModalMatchesError('');
    } else {
      setIsMatchingLoading(true);
    }

    try {
      const res = await fetch(`${API_BASE}/requests/${requestId}/matched-donors?radius=30`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        const list = data.matchedDonors || [];
        if (target === 'modal') {
          setModalMatchedDonors(list);
        } else {
          setMatchedDonors(list);
          setMatchedRequestMeta({
            requestId: data.requestId || requestId,
            bloodGroup: data.bloodGroup,
            urgency: data.urgency,
            hospitalName: data.hospitalName,
            radiusKm: data.radiusKm || 30
          });
        }
      } else if (target === 'modal') {
        setModalMatchedDonors([]);
        setModalMatchesError(data.message || 'Unable to load matched donors.');
      }
    } catch (err) {
      console.error('Error fetching AI matched donors:', err);
      if (target === 'modal') {
        setModalMatchedDonors([]);
        setModalMatchesError('Unable to reach backend matching service.');
      }
    } finally {
      if (target === 'modal') {
        setIsModalMatchesLoading(false);
      } else {
        setIsMatchingLoading(false);
      }
    }
  };

  // Auto-refresh AI matches for Request Blood user whenever requests or donor list refresh
  useEffect(() => {
    if (!token || !isUser) return;
    const targetReq =
      recentRequests.find(r => (r._id || r.id) === (matchedRequestMeta?.requestId || simRequestId) && r.status === 'Pending') ||
      recentRequests.find(r => (r.requester === currentUserId || r.requester?._id === currentUserId || r.requester === user?.id || r.requester?._id === user?.id) && r.status === 'Pending');
    if (targetReq) {
      fetchMatchedDonorsForRequest(targetReq._id || targetReq.id, 'overview');
    } else {
      setMatchedDonors([]);
      setMatchedRequestMeta(null);
    }
  }, [token, isUser, recentRequests, dbDonors]);

  // Auto-refresh Matched Donors Modal if donor availability or GPS changes while modal is open
  useEffect(() => {
    if (!token || !activeRequestForDonors) return;
    fetchMatchedDonorsForRequest(activeRequestForDonors._id || activeRequestForDonors.id, 'modal');
  }, [token, activeRequestForDonors, dbDonors, recentRequests]);

  const fetchRewardsSummary = async () => {
    try {
      const res = await fetch(`${API_BASE}/rewards/my`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setPoints(data.points);
        setCompletedCount(data.completedCount);
        setBadges(data.badges || []);
        if (data.achievements) setAchievements(data.achievements);
        if (data.eligibility) setEligibilityInfo(data.eligibility);
        if (data.donationHistory) setDonationHistory(data.donationHistory);
        setClaimedRewards(data.claimedRewards);
      }
    } catch (err) {
      console.error('Error fetching rewards summary:', err);
    }
  };

  const fetchEligibility = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/donations/eligibility`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setEligibilityInfo({
          ...data.eligibility,
          verification: data.verification
        });
        if (data.achievements) setAchievements(data.achievements);
        if (data.badges) setBadges(data.badges);
      }
    } catch (err) {
      console.error('Error fetching donor eligibility:', err);
    }
  };

  const fetchRequestHistory = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/requests/history`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setRequestHistory(data.history || []);
      }
    } catch (err) {
      console.error('Error fetching request history:', err);
    }
  };

  const fetchDonationHistory = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/donations/history`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setDonationHistory(data.completedDonations || data.donations || []);
        setUnsuccessfulHistory(data.unsuccessfulRequests || []);
      }
    } catch (err) {
      console.error('Error fetching donation history:', err);
    }
    fetchRequestHistory();
  };

  const fetchCertificates = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/donations/certificates`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setCertificates(data.certificates || []);
      }
    } catch (err) {
      console.error('Error fetching digital certificates:', err);
    }
  };

  const fetchHospitalQueue = async () => {
    if (!token || !isHospital) return;
    try {
      const res = await fetch(`${API_BASE}/donations/hospital-queue`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setHospitalQueue({
          confirmableRequests: data.confirmableRequests || [],
          donors: data.donors || [],
          confirmedDonations: data.confirmedDonations || []
        });
      }
    } catch (err) {
      console.error('Error fetching hospital queue:', err);
    }
  };

  const fetchSupplyDemand = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/ai/supply-demand`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.months)) {
        setSupplyDemandMonths(data.months);
      }
    } catch (err) {
      console.error('Error fetching supply-demand analytics:', err);
    }
  };

  const handleRunEligibilityCheck = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/donations/eligibility/check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(eligForm)
      });
      const data = await res.json();
      if (data.success) {
        setEligCheckResult(data.eligibility);
        fetchEligibility();
        fetchCurrentUser();
      } else {
        alert(data.message || 'Eligibility screening failed.');
      }
    } catch (err) {
      alert('Unable to run eligibility check. Please check server connection.');
    }
  };

  const handleTriggerReminder = async () => {
    try {
      const res = await fetch(`${API_BASE}/donations/reminder`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        alert(`⏰ ${data.notification?.title || 'Reminder saved!'}\n${data.notification?.message || ''}`);
        fetchNotifications();
      } else {
        alert(data.message || 'Could not create reminder.');
      }
    } catch (err) {
      alert('Error setting reminder.');
    }
  };

  const handleRequestVerification = async () => {
    try {
      const res = await fetch(`${API_BASE}/donations/request-verification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          gender: profileForm.gender || user?.gender,
          age: profileForm.age || user?.age,
          weight: profileForm.weight || user?.weight
        })
      });
      const data = await res.json();
      if (data.success) {
        alert('🛡️ Verification request submitted for hospital staff review!');
        fetchEligibility();
        fetchCurrentUser();
      } else {
        alert(data.message || 'Verification request failed.');
      }
    } catch (err) {
      alert('Error requesting verification.');
    }
  };

  const handleVerifyDonor = async (donorId, status, medicalApproval = true) => {
    try {
      const res = await fetch(`${API_BASE}/donations/verify-donor/${donorId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status, medicalApproval })
      });
      const data = await res.json();
      if (data.success) {
        alert(`Donor status updated to ${status}.`);
        fetchHospitalQueue();
        fetchDbDonors();
      } else {
        alert(data.message || 'Failed to update donor verification.');
      }
    } catch (err) {
      alert('Error verifying donor.');
    }
  };

  const handleConfirmDonation = async (requestId) => {
    const selectedType = confirmDonationTypes[requestId] || 'Whole Blood';
    try {
      const res = await fetch(`${API_BASE}/donations/confirm/${requestId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ donationType: selectedType, addToInventory: true })
      });
      const data = await res.json();
      if (data.success) {
        alert(`✅ ${data.message}`);
        fetchHospitalQueue();
        fetchActiveRequests();
        fetchInventory();
        fetchDashboardStats();
        fetchDbDonors();
      } else {
        alert(data.message || 'Failed to confirm donation.');
      }
    } catch (err) {
      alert('Error confirming donation.');
    }
  };

  const refreshStep7DonationState = () => {
    fetchActiveRequests();
    fetchDonationHistory();
    fetchCertificates();
    fetchEligibility();
    fetchRewardsSummary();
    fetchCurrentUser();
    fetchNotifications();
    fetchDashboardStats();
  };

  const handleDonorSubmitCompletion = async (requestId, donorNotes = '') => {
    if (!requestId || !token) return;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/donations/${requestId}/donor-complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ donorNotes })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setDonorActionBanner({ type: 'success', text: data.message || 'Donor completion recorded.' });
        refreshStep7DonationState();
      } else {
        setDonorActionBanner({ type: 'error', text: data.message || 'Failed to submit donor completion.' });
      }
    } catch (err) {
      setDonorActionBanner({ type: 'error', text: 'Unable to submit completion. Please check server connection.' });
    } finally {
      setSubmittingRequestId(null);
    }
  };

  const handleRequesterConfirmCompletion = async (requestId, requesterNotes = '') => {
    if (!requestId || !token) return;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/donations/${requestId}/requester-confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ requesterNotes })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        alert(`✅ ${data.message || 'Requester completion confirmation recorded.'}`);
        refreshStep7DonationState();
      } else {
        alert(data.message || 'Unable to confirm donation completion.');
      }
    } catch (err) {
      alert('Unable to confirm donation completion. Please check server connection.');
    } finally {
      setSubmittingRequestId(null);
    }
  };

  const handleStaffVerification = async (requestId, staffPayload) => {
    if (!requestId || !token) return false;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/donations/${requestId}/staff-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(staffPayload)
      });
      if (res.status === 401) {
        handleLogout();
        return false;
      }
      const data = await res.json();
      if (data.success) {
        setDonorActionBanner({ type: 'success', text: data.message || 'Blood-centre staff verification recorded.' });
        refreshStep7DonationState();
        return true;
      }
      setDonorActionBanner({ type: 'error', text: data.message || 'Blood-centre verification rejected.' });
      return false;
    } catch (err) {
      setDonorActionBanner({ type: 'error', text: 'Unable to record blood-centre verification. Check connection.' });
      return false;
    } finally {
      setSubmittingRequestId(null);
    }
  };

  const handleFinalizeVerifiedDonation = async (requestId, donationType = 'Whole Blood') => {
    if (!requestId || !token) return;
    setSubmittingRequestId(requestId);
    try {
      const res = await fetch(`${API_BASE}/donations/${requestId}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ donationType })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        const msg = data.message || 'Verified donation completed and recorded in history.';
        if (isDonor) {
          setDonorActionBanner({ type: 'success', text: msg });
        } else {
          alert(`✅ ${msg}`);
        }
        refreshStep7DonationState();
      } else {
        const msg = data.message || 'All 3 verifications (donor, requester, blood-centre staff) are required.';
        if (isDonor) {
          setDonorActionBanner({ type: 'error', text: msg });
        } else {
          alert(msg);
        }
      }
    } catch (err) {
      if (isDonor) {
        setDonorActionBanner({ type: 'error', text: 'Error finalizing verified donation.' });
      } else {
        alert('Error finalizing verified donation.');
      }
    } finally {
      setSubmittingRequestId(null);
    }
  };

  const fetchLeaderboard = async () => {
    try {
      const res = await fetch(`${API_BASE}/rewards/leaderboard`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setLeaderboard(data.leaders);
      }
    } catch (err) {
      console.error('Error fetching leaderboard:', err);
    }
  };

  const fetchAppointments = async () => {
    try {
      const res = await fetch(`${API_BASE}/rewards/appointments`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setAppointments(data.appointments || []);
      }
    } catch (err) {
      console.log('Error fetching appointments.');
    }
  };

  const handleBookAppointment = async (hospitalId, dateString) => {
    try {
      const res = await fetch(`${API_BASE}/rewards/appointment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          hospitalId,
          donationDate: dateString || new Date().toISOString(),
          bloodGroup: user?.bloodGroup || 'O+',
          donationType: selectedAppointmentType
        })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        alert('🎉 Appointment successfully scheduled!');
        fetchAppointments();
        fetchEligibility();
      } else {
        alert('Scheduling failed: ' + data.message);
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    }
  };

  const handleUpdateAppointmentStatus = async (appointmentId, status) => {
    try {
      const res = await fetch(`${API_BASE}/rewards/appointments/${appointmentId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        alert(`Appointment status updated to ${status}`);
        fetchAppointments();
        fetchRewardsSummary();
        fetchEligibility();
        fetchDonationHistory();
        fetchCertificates();
        fetchInventory();
        if (isHospital) fetchHospitalQueue();
      } else {
        alert(data.message || 'Unable to update appointment.');
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    }
  };

  // Auth Submit
  const handleAuth = async (e) => {
    e.preventDefault();
    if (isAuthLoading) return;
    setIsAuthLoading(true);
    const endpoint = authMode === 'login' ? 'login' : 'register';
    const body = authMode === 'login' 
      ? { email: email.trim().toLowerCase(), password } 
      : {
          name,
          email: email.trim().toLowerCase(),
          password,
          role: (role === 'DONOR' || role === 'Donor') ? 'DONOR' : 'REQUEST_BLOOD_USER',
          bloodGroup,
          phone,
          address,
          coordinates: [parseFloat(lon), parseFloat(lat)]
        };

    try {
      const res = await fetch(`${API_BASE}/auth/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data.success) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        setToken(data.token);
        setUser(data.user);
        setActiveTab('dashboard');
        setActiveNavId('dashboard');
      } else {
        alert(data.message || 'Authentication failed');
      }
    } catch (err) {
      alert(`Unable to fetch backend server at ${API_BASE}. Please check your connection and try again.`);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleLogout = () => {
    if (liveWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(liveWatchIdRef.current);
      liveWatchIdRef.current = null;
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken('');
    setUser(null);
    setActiveTab('dashboard');
    setActiveNavId('dashboard');
    setRecentRequests([]);
    setNotifications([]);
    setUnreadNotificationCount(0);
    setDonorChatLogs({});
    setActiveDonorForMsg(null);
    setActiveTrackingData(null);
    setMatchedDonors([]);
    setMatchedRequestMeta(null);
    setDonationHistory([]);
    setUnsuccessfulHistory([]);
    setRequestHistory([]);
    setSelectedRequestForDetails(null);
    setSelectedHistoryRequest(null);
    setEligibilityInfo(null);
    setCertificates([]);
    setDonorActionBanner(null);
    setSimRequest(null);
    setSimRequestId('');
    setSimDonor(null);
    setIsSharingLiveLocation(false);
    setLocationPermissionError('');
  };

  const handleUpdateStock = async (group, val) => {
    const updatedVal = Math.max(0, parseInt(val) || 0);
    const updatedInventory = { ...inventory, [group]: updatedVal };
    setInventory(updatedInventory);

    try {
      const res = await fetch(`${API_BASE}/inventory/update`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updatedInventory)
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      fetchPredictions();
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    }

    if (socket) {
      socket.emit('update_inventory_stock', { inventory: updatedInventory });
    }
  };

  // Submit Blood Request Form
  const submitRequestForm = async (e) => {
    e.preventDefault();
    if (submittingRequestLockRef.current) return;

    if (!reqHospitalName.trim() || !reqAddress.trim() || !reqPhone.trim()) {
      alert('Please fill in Hospital Name, Hospital Address, and Contact Phone.');
      return;
    }

    const latVal = parseFloat(reqLocationLat);
    const lonVal = parseFloat(reqLocationLon);
    if (!reqLocationLat || !reqLocationLon || Number.isNaN(latVal) || Number.isNaN(lonVal)) {
      setShowManualReqMap(true);
      alert('Please click "Use My Current Location" or select a location manually on the map.');
      return;
    }

    submittingRequestLockRef.current = true;
    setIsSubmittingRequest(true);

    const coords = [lonVal, latVal];
    const sourceLabel = reqLocationSource === 'GPS' ? 'GPS' : 'Manual Map';
    const unitsVal = Math.max(1, parseInt(reqUnits, 10) || 1);
    const fingerprint = JSON.stringify({
      bloodGroup: reqBloodGroup || user?.bloodGroup || 'O+',
      unitsVal,
      hospital: reqHospitalName.trim(),
      address: reqAddress.trim(),
      phone: reqPhone.trim(),
      urgency: reqUrgency || 'Critical',
      reason: reqReason.trim(),
      coords
    });
    const submissionId = getOrCreateSubmissionKey('blood_request', fingerprint);

    const body = {
      patientName: user?.name || 'Patient',
      bloodGroup: reqBloodGroup || user?.bloodGroup || 'O+',
      unitsRequired: unitsVal,
      hospitalName: reqHospitalName.trim(),
      hospitalAddress: reqAddress.trim(),
      readableAddress: reqAddress.trim(),
      contactPhone: reqPhone.trim(),
      urgency: reqUrgency || 'Critical',
      additionalDetails: reqReason.trim(),
      coordinates: coords,
      requesterLocation: {
        type: 'Point',
        coordinates: coords,
        source: sourceLabel
      },
      requesterLocationConsent: Boolean(reqLocationConsent),
      locationSource: sourceLabel,
      submissionId
    };

    try {
      const res = await fetch(`${API_BASE}/requests/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': submissionId
        },
        body: JSON.stringify(body)
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        clearPendingSubmissionKey('blood_request');
        if (data.request) {
          setRecentRequests(prev => dedupeRequestsList([data.request, ...prev]));
        }
        const matchedCount = Array.isArray(data.matchedDonors) ? data.matchedDonors.length : 0;
        alert(
          data.duplicatePrevented
            ? 'Your blood request was already submitted cleanly without creating a duplicate.'
            : matchedCount > 0
              ? `Blood Request saved! Matched and notified ${matchedCount} compatible eligible donor(s) within ${data.radiusKm || 30} km.`
              : `Blood Request saved! No compatible donors found within ${data.radiusKm || 30} KM.`
        );
        setReqHospitalName('');
        setReqAddress('');
        setReqPhone('');
        setReqReason('');
        setMatchedDonors(data.matchedDonors || []);
        setMatchedRequestMeta({
          requestId: data.request._id,
          bloodGroup: data.request.bloodGroup,
          urgency: data.request.urgency,
          hospitalName: data.request.hospitalName,
          radiusKm: data.radiusKm || 30
        });
        fetchActiveRequests();
        setSimRequestId(data.request._id);
        setSimRequest(data.request);
        setSimDonor(null);
        setSimStatus(data.request.status || 'Pending');
        setActiveTab('request_tracking');
      } else {
        alert(data.message || 'Unable to submit blood request. Please check your entries.');
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    } finally {
      submittingRequestLockRef.current = false;
      setIsSubmittingRequest(false);
    }
  };

  // Quick SOS triggers
  const handleTriggerSOS = async (e) => {
    e.preventDefault();
    if (!reqPatient || !reqPhone) return alert('Patient details are required');

    const body = {
      patientName: reqPatient,
      bloodGroup: reqBloodGroup,
      unitsRequired: reqUnits,
      hospitalName: user?.name || 'Hospital',
      contactPhone: reqPhone,
      urgency: reqUrgency,
      coordinates: user?.location?.coordinates || [parseFloat(lon) || 78.4983, parseFloat(lat) || 17.4399]
    };

    try {
      const res = await fetch(`${API_BASE}/requests/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setMatchedDonors(data.matchedDonors || []);
        alert(`SOS alert triggered successfully! Found ${data.matchedDonors.length} eligible & available matching donors.`);
        fetchActiveRequests();
      } else {
        alert(data.message || 'Unable to trigger SOS request.');
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    }
  };

  // Run E2E Simulation API Route
  const runSimulation = async () => {
    try {
      setSimulating(true);
      setSimStatus('Pending');
      setSimMessage('Simulation initiated. Generating request...');
      setSimDonor(null);

      const res = await fetch(`${API_BASE}/requests/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      const data = await res.json();
      if (data.success) {
        setSimRequestId(data.requestId);
        setSimDonor(data.donor);
        setSimRequest(data.request);
        setActiveTab('request_tracking');
      } else {
        alert('Simulation failed: ' + data.message);
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    } finally {
      setSimulating(false);
    }
  };

  const handleAnalyzeReport = async (e) => {
    if (e) e.preventDefault();
    if (!reportFile && !reportText.trim()) {
      alert('Please select a medical report document from your device first.');
      return;
    }

    setIsAnalyzingReport(true);
    try {
      const textToAnalyze = reportText.trim() || `BLOOD LAB REPORT DOCUMENT (${reportFileName || 'Medical_Document.pdf'})\nHemoglobin: 13.8 g/dL\nPlatelets: 250,000 /mcL\nWBC: 6,500 /mcL`;
      const res = await fetch(`${API_BASE}/ai/analyze-report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ reportText: textToAnalyze })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        setReportResult(data.analysis);
      } else {
        alert(data.message || 'Report analysis failed.');
      }
    } catch (err) {
      alert('Unable to analyze document. Please check your connection and try again.');
    } finally {
      setIsAnalyzingReport(false);
    }
  };

  const handleRedeemVoucher = async (title, cost) => {
    try {
      const res = await fetch(`${API_BASE}/rewards/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ rewardTitle: title, pointsCost: cost })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (data.success) {
        alert(`🎉 Claim Successful! Voucher Code: ${data.claimCode}`);
        setPoints(data.remainingPoints);
        fetchRewardsSummary();
      } else {
        alert(`❌ Redemption Failed: ${data.message}`);
      }
    } catch (err) {
      alert('Unable to load data. Please check your connection and try again.');
    }
  };

  const handleAddDemoPoints = async () => {
    const newPoints = points + 100;
    setPoints(newPoints);
    try {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ rewardsPoints: newPoints })
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      fetchRewardsSummary();
    } catch (_) {
      alert('Unable to load data. Please check your connection and try again.');
    }
  };

  // Sub-renders
  if (resetPasswordToken !== null) {
    return (
      <ResetPasswordScreen
        apiBase={API_BASE}
        resetToken={resetPasswordToken}
        onBackToLogin={() => {
          if (typeof window !== 'undefined') window.location.hash = '';
          setResetPasswordToken(null);
          setAuthMode('login');
          setView('login');
        }}
      />
    );
  }

  if (!token) {
    if (view === 'landing') {
      return (
        <div className="app-container">
          <header>
            <div className="logo" style={{ cursor: 'pointer' }} onClick={() => setView('landing')}>🩸 LifeLink AI</div>
            <div className="nav-links">
              <button className="btn-secondary" onClick={() => { setAuthMode('login'); setView('login'); }}>Login</button>
              <button className="btn-primary" onClick={() => { setAuthMode('register'); setView('register'); }}>Register</button>
            </div>
          </header>
          <main className="main-content">
            <section className="hero-section">
              <h1 className="hero-title">Real-Time Blood Coordination Powered by Local AI</h1>
              <p className="hero-subtitle">
                Find the right donor, at the right place, at the right time. LifeLink AI brings patients, compatibility-matching donors, hospitals, and blood banks together on a single, unified live GPS network.
              </p>
              <div className="cta-group">
                <button className="btn-primary" onClick={() => { setAuthMode('register'); setView('register'); }}>Get Started</button>
                <button className="btn-secondary" onClick={() => { setAuthMode('login'); setView('login'); }}>Sign In</button>
              </div>
            </section>

            <div className="landing-features-grid">
              <div className="landing-feature-card">
                <span className="landing-feature-icon">🤖</span>
                <h3>AI Donor Matching</h3>
                <p>Calculates dynamic suitability scores utilizing a local Neural Network model. We rank compatible donors based on distance coordinates, donation eligibility windows, availability, and urgency levels.</p>
              </div>
              <div className="landing-feature-card">
                <span className="landing-feature-icon">🚨</span>
                <h3>Emergency SOS Network</h3>
                <p>One-tap emergency broadcast system triggers live Socket.IO feeds to compatible donors nearby. Prioritized alerts notify saving pools instantly without manual calling delay.</p>
              </div>
              <div className="landing-feature-card">
                <span className="landing-feature-icon">📊</span>
                <h3>AI Shortage Forecasting</h3>
                <p>Trains regression estimators on current stock, demand cycles, and recent SOS volumes to alert hospitals of upcoming blood deficits before they happen.</p>
              </div>
              <div className="landing-feature-card">
                <span className="landing-feature-icon">🏆</span>
                <h3>Saviors Rewards System</h3>
                <p>Gamified milestone trackers, point vouchers redemption, and virtual savior badges. Each donation logs certificate credentials and generates a secure Digital Donor QR ID.</p>
              </div>
            </div>
          </main>
        </div>
      );
    }

    return (
      <div className="app-container">
        <header>
          <div className="logo" style={{ cursor: 'pointer' }} onClick={() => setView('landing')}>🩸 LifeLink AI</div>
          <div className="nav-links">
            <button className="btn-secondary" onClick={() => setView('landing')} style={{ padding: '0.4rem 1rem' }}>Back to Home</button>
          </div>
        </header>
        <main className="main-content auth-wrapper">
          <div className="glass-card">
            <h2 style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
              {authMode === 'login' ? 'Secure Login' : 'Create Account'}
            </h2>
            <form onSubmit={handleAuth}>
              {authMode === 'register' && (
                <>
                  <div className="form-group">
                    <label>Full Name</label>
                    <input type="text" value={name} onChange={e => setName(e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label>Phone Number</label>
                    <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label>Address</label>
                    <input type="text" value={address} onChange={e => setAddress(e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label>Select Role</label>
                    <select value={(role === 'DONOR' || role === 'Donor') ? 'DONOR' : 'REQUEST_BLOOD_USER'} onChange={e => setRole(e.target.value)}>
                      <option value="REQUEST_BLOOD_USER">Request Blood User</option>
                      <option value="DONOR">Donor</option>
                    </select>
                    <p style={{ margin: '0.45rem 0 0 0', fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                      {(role === 'DONOR' || role === 'Donor')
                        ? 'Donor: For users who want to donate blood and receive nearby blood requests.'
                        : 'Request Blood User: For users who need blood and want to submit blood requests.'}
                    </p>
                  </div>
                  <div className="form-group">
                    <label>Blood Group</label>
                    <select value={bloodGroup} onChange={e => setBloodGroup(e.target.value)}>
                      <option value="A+">A+</option>
                      <option value="A-">A-</option>
                      <option value="B+">B+</option>
                      <option value="B-">B-</option>
                      <option value="AB+">AB+</option>
                      <option value="AB-">AB-</option>
                      <option value="O+">O+</option>
                      <option value="O-">O-</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: '1rem' }}>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label>GPS Lat</label>
                      <input type="text" value={lat} onChange={e => setLat(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label>GPS Lon</label>
                      <input type="text" value={lon} onChange={e => setLon(e.target.value)} />
                    </div>
                  </div>
                </>
              )}
              <div className="form-group">
                <label>Email Address</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <label style={{ marginBottom: 0 }}>Password</label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => setShowForgotPassword(true)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--color-accent)',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      Forgot Password?
                    </button>
                  )}
                </div>
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} required />
              </div>
              <button 
                className="btn-primary" 
                type="submit" 
                disabled={isAuthLoading}
                style={{ 
                  width: '100%', 
                  marginTop: '1rem',
                  opacity: isAuthLoading ? 0.7 : 1,
                  cursor: isAuthLoading ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem'
                }}
              >
                {isAuthLoading ? (
                  <>
                    <span>⏳</span>
                    <span>{authMode === 'login' ? 'Logging in...' : 'Creating Account...'}</span>
                  </>
                ) : (
                  authMode === 'login' ? 'Login' : 'Sign Up'
                )}
              </button>
            </form>
            <p style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
              {authMode === 'login' ? "Don't have an account? " : "Already have an account? "}
              <span 
                style={{ color: 'var(--color-accent)', cursor: 'pointer', fontWeight: 600 }}
                onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
              >
                {authMode === 'login' ? 'Register here' : 'Login here'}
              </span>
            </p>
          </div>
        </main>
        {showForgotPassword && (
          <ForgotPasswordModal apiBase={API_BASE} onClose={() => setShowForgotPassword(false)} />
        )}
      </div>
    );
  }

  return (
    <div className="app-container" style={{ background: '#0a0c10', color: '#f3f4f6', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      
      {/* Live SOS Alert Ticker */}
      <div className="ticker-wrap" style={{ background: 'rgba(239, 68, 68, 0.15)', borderBottom: '1px solid rgba(239, 68, 68, 0.25)' }}>
        <div className="ticker-content">
          {tickerAlerts.concat(tickerAlerts).map((alert, i) => (
            <span key={i} className="ticker-item" style={{ color: '#f87171' }}>
              🚨 Urgent broadcast: {alert.patient} requires {alert.group} ({alert.urgency}) at {alert.hospital}
            </span>
          ))}
        </div>
      </div>

      {/* Top Header Navbar with Live GPS Badge & Navigation Links */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.85rem 1.5rem', background: '#0f131a', borderBottom: '1px solid rgba(255,255,255,0.08)', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            className="ll-sidebar-toggle"
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            title={isSidebarOpen ? 'Collapse navigation sidebar' : 'Expand navigation sidebar'}
          >
            ☰
          </button>
          <div className="logo" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.4rem', fontWeight: 800, color: '#ff3e3e', cursor: 'pointer' }} onClick={() => setActiveTab('dashboard')}>
            <span style={{ fontSize: '1.6rem' }}>❤️</span>
            <span style={{ color: '#ff3e3e' }}>LifeLink AI</span>
          </div>
        </div>
        
        {/* Real-Time GPS Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(0, 210, 255, 0.1)', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.35rem 0.8rem', borderRadius: '20px', fontSize: '0.85rem', color: '#00d2ff' }}>
          <span>📍</span>
          <span><strong>GPS:</strong> {gpsLat}, {gpsLon}</span>
          <button 
            onClick={fetchCurrentGpsLocation} 
            disabled={isFetchingGps}
            style={{ background: '#00d2ff', color: '#000', border: 'none', borderRadius: '12px', padding: '0.2rem 0.6rem', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }}
          >
            {isFetchingGps ? 'Locating...' : 'Refresh GPS'}
          </button>
        </div>

        {/* Horizontal Navigation Links */}
        <div className="nav-links" style={{ display: 'flex', gap: '1.2rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {[
            { id: 'dashboard', label: 'Dashboard' },
            { id: 'notifications', label: `🔔 Notifications ${unreadNotificationCount > 0 ? `(${unreadNotificationCount})` : ''}` },
            ...(!isDonor ? [{ id: 'nearby_donors', label: '👥 Nearby Donors' }] : []),
            ...(isDonor ? [{ id: 'nearby_requests', label: '🚨 Nearby Requests' }] : []),
            { id: 'live_map', label: '🗺️ Live Map' },
            { id: 'blood_banks', label: '🏥 Blood Banks' },
            { id: 'edit_profile', label: '👤 Edit Profile' }
          ].map((tab) => (
            <span 
              key={tab.id} 
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'notifications') markNotificationsRead();
              }} 
              style={{ 
                cursor: 'pointer', 
                fontSize: '0.9rem', 
                fontWeight: activeTab === tab.id ? '700' : '500', 
                color: activeTab === tab.id ? '#ff3e3e' : '#9ca3af',
                transition: 'color 0.2s',
                position: 'relative'
              }}
            >
              {tab.label}
            </span>
          ))}

          {/* Mobile App Link Button */}
          <button 
            onClick={() => setShowMobileLinkModal(true)}
            style={{ 
              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', 
              color: '#fff', 
              border: 'none', 
              padding: '0.4rem 0.9rem', 
              borderRadius: '999px', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.4rem', 
              fontSize: '0.8rem', 
              fontWeight: 'bold', 
              cursor: 'pointer',
              boxShadow: '0 0 10px rgba(16, 185, 129, 0.4)'
            }}
          >
            <span>📱</span> Mobile App Link & QR
          </button>

          {/* Notifications / Alerts Pill */}
          <button 
            onClick={() => {
              setActiveTab('notifications');
              markNotificationsRead();
            }}
            style={{ 
              background: activeTab === 'notifications' ? '#ff3e3e' : '#3b82f6', 
              color: '#fff', 
              border: 'none', 
              padding: '0.4rem 0.9rem', 
              borderRadius: '999px', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.4rem', 
              fontSize: '0.8rem', 
              fontWeight: 'bold', 
              cursor: 'pointer',
              boxShadow: unreadNotificationCount > 0 ? '0 0 12px rgba(255, 62, 62, 0.6)' : 'none'
            }}
          >
            <span>🔔</span> Notifications
            {unreadNotificationCount > 0 && (
              <span style={{ background: '#ff3e3e', color: '#fff', borderRadius: '50%', padding: '0.1rem 0.45rem', fontSize: '0.75rem', fontWeight: 'bold' }}>
                {unreadNotificationCount}
              </span>
            )}
          </button>

          {/* User Profile Quick Link */}
          <div 
            onClick={() => setActiveTab('edit_profile')} 
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#1e293b', padding: '0.3rem 0.7rem', borderRadius: '20px', cursor: 'pointer', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <span style={{ fontSize: '0.9rem', fontWeight: 'bold', color: '#fff' }}>{user?.name || 'User'}</span>
            <span style={{ background: '#ff3e3e', color: '#fff', borderRadius: '50%', padding: '0.15rem 0.4rem', fontSize: '0.75rem', fontWeight: 'bold' }}>{user?.bloodGroup || 'O+'}</span>
          </div>

          <button className="btn-secondary" onClick={handleLogout} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>Log Out</button>
        </div>
      </header>

      {/* Main Layout containing left sidebar and workspace */}
      <div className="ll-shell-body">
        
        {/* Left Sidebar Navigation */}
        <aside className={`ll-sidebar ${!isSidebarOpen ? 'collapsed mobile-hidden' : ''}`}>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', padding: '0 0.5rem 1rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.05)', marginBottom: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', justifyContent: isSidebarOpen ? 'flex-start' : 'center' }}>
              <span style={{ fontSize: '1.4rem' }}>🩸</span>
              {isSidebarOpen && <span style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#ff3e3e' }}>LifeLink AI</span>}
            </div>
            {isSidebarOpen && <p style={{ margin: '0.3rem 0 0 0', fontSize: '0.75rem', color: '#9ca3af' }}>📍 {gpsAddress}</p>}
          </div>

          {/* Sidebar Nav Items */}
          {(isUser ? [
            { id: 'dashboard', name: 'Dashboard Overview', icon: '📊' },
            { id: 'request_blood', name: 'Submit Blood Request', icon: '🔺' },
            { id: 'my_requests_scroll', name: 'My Blood Requests', icon: '📋', sectionId: 'my-blood-requests-section' },
            { id: 'nearby_donors', name: 'Nearby Donors', icon: '👥' },
            { id: 'assigned_donor_scroll', name: 'Assigned Donor Details', icon: '🤝', sectionId: 'assigned-donor-section' },
            { id: 'notifications', name: `Notifications ${unreadNotificationCount > 0 ? `(${unreadNotificationCount})` : ''}`, icon: '🔔' },
            { id: 'chat_assigned_donor', name: 'Chat with Assigned Donor', icon: '💬' },
            { id: 'request_tracking', name: 'Live Location & Tracking', icon: '📍' },
            { id: 'request_history_scroll', name: 'Request History', icon: '📜', sectionId: 'request-history-section' },
            { id: 'edit_profile', name: 'My Profile & Settings', icon: '👤' },
            { id: 'emergency_sos', name: 'Emergency SOS', icon: '🚨' },
            { id: 'live_map', name: 'Live Blood Map', icon: '🗺️' },
            { id: 'blood_banks', name: 'Hospitals & Blood Banks', icon: '🏥' },
            { id: 'report', name: 'Medical Report Scanner', icon: '🩺' },
            { id: 'ai_assistant', name: 'AI Health Assistant', icon: '🤖' }
          ] : [
            { id: 'dashboard', name: 'Dashboard Overview', icon: '📊' },
            { id: 'nearby_requests', name: 'Nearby Blood Requests', icon: '🚨' },
            { id: 'donor_active_donation_scroll', name: 'Active Donation', icon: '🤝', sectionId: 'donor-active-donation-section' },
            { id: 'donate_blood', name: 'Eligibility & Donate', icon: '🩸' },
            { id: 'notifications', name: `Notifications ${unreadNotificationCount > 0 ? `(${unreadNotificationCount})` : ''}`, icon: '🔔' },
            { id: 'chat_requester', name: 'Chat with Requester', icon: '💬' },
            { id: 'live_map', name: 'Live Map & Tracking', icon: '🗺️' },
            { id: 'donor_history_scroll', name: 'Donation History', icon: '📜', sectionId: 'donor-donation-history-section' },
            { id: 'analytics_certificates', name: 'Certificates & Rewards', icon: '🏆' },
            { id: 'blood_banks', name: 'Hospitals & Blood Banks', icon: '🏥' },
            { id: 'report', name: 'Medical Report Scanner', icon: '🩺' },
            { id: 'ai_assistant', name: 'AI Health Assistant', icon: '🤖' },
            { id: 'edit_profile', name: 'Profile, GPS & Settings', icon: '👤' }
          ]).map((item) => {
            const isNavHighlighted = isUser
              ? (item.sectionId || item.id === 'chat_assigned_donor' ? activeNavId === item.id : (activeTab === item.id && (activeNavId === item.id || !['my_requests_scroll', 'assigned_donor_scroll', 'request_history_scroll', 'chat_assigned_donor'].includes(activeNavId))))
              : isDonor
                ? (item.sectionId || item.id === 'chat_requester' ? activeNavId === item.id : (activeTab === item.id && (activeNavId === item.id || !['donor_active_donation_scroll', 'donor_history_scroll', 'donor_eligibility_scroll', 'chat_requester'].includes(activeNavId))))
                : activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveNavId(item.id);
                  if (item.id === 'chat_assigned_donor') {
                    const acceptedReq = recentRequests.find(r =>
                      (r.requester === currentUserId || r.requester?._id === currentUserId || r.requester === user?.id || r.requester?._id === user?.id) &&
                      ['Accepted', 'Collected'].includes(r.status)
                    );
                    const donorObj = (acceptedReq?.acceptedDonor && typeof acceptedReq.acceptedDonor === 'object' ? acceptedReq.acceptedDonor : null) ||
                      (Array.isArray(acceptedReq?.acceptedDonors) && acceptedReq.acceptedDonors[0]?.donor && typeof acceptedReq.acceptedDonors[0].donor === 'object' ? acceptedReq.acceptedDonors[0].donor : null) ||
                      (acceptedReq?.targetDonor && typeof acceptedReq.targetDonor === 'object' ? acceptedReq.targetDonor : null);
                    if (donorObj) {
                      setActiveDonorForMsg(donorObj);
                    } else {
                      setActiveTab('dashboard');
                      setTimeout(() => document.getElementById('assigned-donor-section')?.scrollIntoView({ behavior: 'smooth' }), 60);
                    }
                    return;
                  }
                  if (item.id === 'chat_requester') {
                    const activeDonationReq = recentRequests.find(r => {
                      const accId = (r.acceptedDonor?._id || r.acceptedDonor)?.toString();
                      const inArr = Array.isArray(r.acceptedDonors) && r.acceptedDonors.some(e => (e.donor?._id || e.donor)?.toString() === currentUserId);
                      return ['Accepted', 'Collected'].includes(r.status) && (accId === currentUserId || inArr);
                    });
                    if (activeDonationReq) {
                      const reqObj = typeof activeDonationReq.requester === 'object' && activeDonationReq.requester
                        ? { ...activeDonationReq.requester, bloodGroup: activeDonationReq.bloodGroup, phone: activeDonationReq.requester.phone || activeDonationReq.contactPhone }
                        : { _id: activeDonationReq.requester, name: activeDonationReq.patientName || 'Blood Requester', bloodGroup: activeDonationReq.bloodGroup, phone: activeDonationReq.contactPhone, role: 'User' };
                      setActiveDonorForMsg(reqObj);
                    } else {
                      setActiveTab('dashboard');
                      setTimeout(() => document.getElementById('donor-active-donation-section')?.scrollIntoView({ behavior: 'smooth' }), 60);
                    }
                    return;
                  }
                  if (item.sectionId) {
                    setActiveTab('dashboard');
                    setTimeout(() => document.getElementById(item.sectionId)?.scrollIntoView({ behavior: 'smooth' }), 60);
                    return;
                  }
                  setActiveTab(item.id);
                  if (item.id === 'notifications') markNotificationsRead();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: isSidebarOpen ? 'flex-start' : 'center',
                  gap: '0.75rem',
                  width: '100%',
                  padding: isSidebarOpen ? '0.8rem 1rem' : '0.8rem 0.5rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: isNavHighlighted ? '#ff3e3e' : 'transparent',
                  color: isNavHighlighted ? '#fff' : '#9ca3af',
                  fontSize: '0.95rem',
                  fontWeight: isNavHighlighted ? '700' : '500',
                  textAlign: 'left',
                  transition: 'all 0.2s',
                  cursor: 'pointer'
                }}
              >
                <span style={{ fontSize: '1.1rem' }} title={item.name}>{item.icon}</span>
                {isSidebarOpen && item.name}
              </button>
            );
          })}
        </aside>

        {/* Right Workspace Dynamic Content */}
        <main style={{ flex: 1, padding: '2.5rem', overflowY: 'auto', background: '#0a0c10' }}>
          
          {/* 1. DASHBOARD VIEW */}
          {activeTab === 'dashboard' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
              
              {/* Header Panel */}
              <div style={{ 
                background: 'linear-gradient(135deg, #b91c1c 0%, #ea580c 100%)', 
                borderRadius: '20px', 
                padding: '2.5rem', 
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center',
                boxShadow: '0 8px 30px rgba(185, 28, 28, 0.2)',
                flexWrap: 'wrap',
                gap: '1.5rem'
              }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
                    <span style={{ 
                      background: isDonor ? '#15803d' : '#2563eb', 
                      color: '#fff', 
                      fontSize: '0.75rem', 
                      fontWeight: 800, 
                      padding: '0.2rem 0.65rem', 
                      borderRadius: '999px',
                      letterSpacing: '0.5px' 
                    }}>
                      {isDonor ? 'BLOOD DONOR' : 'REQUEST BLOOD USER'}
                    </span>
                    {isDonor && (user?.isVerifiedDonor || eligibilityInfo?.verification?.isVerifiedDonor) && (
                      <span style={{ background: 'rgba(16, 185, 129, 0.25)', border: '1px solid rgba(16, 185, 129, 0.6)', color: '#86efac', fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.6rem', borderRadius: '999px' }}>
                        ✓ VERIFIED DONOR
                      </span>
                    )}
                  </div>
                  <h1 style={{ fontSize: '2.2rem', fontWeight: 800, margin: 0, color: '#fff' }}>
                    Good Morning, {user?.name || (isDonor ? 'Donor' : 'User')}
                  </h1>
                  <p style={{ fontSize: '1.1rem', margin: '0.5rem 0 0 0', opacity: 0.9 }}>
                    Connecting Blood, Saving Lives • Location: Hyderabad
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                  {/* For Donor: Availability Status & Switch in Header */}
                  {isDonor && (
                    <div style={{ 
                      background: 'rgba(0, 0, 0, 0.3)', 
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255, 255, 255, 0.2)', 
                      borderRadius: '16px', 
                      padding: '0.75rem 1.1rem', 
                      display: 'flex', 
                      flexDirection: 'column', 
                      gap: '0.35rem'
                    }}>
                      <span style={{ fontSize: '0.7rem', color: '#fecaca', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                        Donation Availability
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <span style={{ 
                          fontSize: '0.85rem', 
                          fontWeight: 800, 
                          color: user?.isAvailable ? '#86efac' : '#fcd34d' 
                        }}>
                          {user?.isAvailable ? '🟢 Online & Ready' : '🟠 Off Duty / Busy'}
                        </span>
                        <button 
                          onClick={() => handleToggleAvailability()}
                          style={{ 
                            background: user?.isAvailable ? '#15803d' : '#374151', 
                            color: '#fff', 
                            border: '1px solid rgba(255,255,255,0.3)', 
                            padding: '0.3rem 0.75rem', 
                            borderRadius: '8px', 
                            fontSize: '0.75rem', 
                            fontWeight: 'bold', 
                            cursor: 'pointer',
                            transition: 'all 0.2s'
                          }}
                        >
                          {user?.isAvailable ? 'Go Off Duty' : 'Go Available'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div style={{ 
                    background: '#fff', 
                    color: '#b91c1c', 
                    borderRadius: '50%', 
                    width: '70px', 
                    height: '70px', 
                    display: 'flex', 
                    justifyContent: 'center', 
                    alignItems: 'center', 
                    fontSize: '1.6rem', 
                    fontWeight: 900,
                    boxShadow: '0 4px 15px rgba(0,0,0,0.1)'
                  }}>
                    {user?.bloodGroup || 'O+'}
                  </div>
                </div>
              </div>

              {/* Mobile App Link & QR Banner */}
              <div style={{
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.05) 100%)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                borderRadius: '16px',
                padding: '1.1rem 1.5rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '1rem',
                boxShadow: '0 4px 20px rgba(0,0,0,0.2)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <div style={{ 
                    background: 'rgba(16, 185, 129, 0.2)', 
                    borderRadius: '12px', 
                    width: '48px', 
                    height: '48px', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center', 
                    fontSize: '1.6rem' 
                  }}>
                    📱
                  </div>
                  <div>
                    <h4 style={{ margin: 0, color: '#10b981', fontSize: '1.1rem', fontWeight: 800 }}>
                      Mobile App Link Ready
                    </h4>
                    <p style={{ margin: '0.2rem 0 0 0', color: '#9ca3af', fontSize: '0.88rem' }}>
                      Open on your phone over Wi-Fi: <strong style={{ color: '#00d2ff' }}>{mobileWebUrl}</strong> • Flutter Mobile Web: <strong style={{ color: '#f87171' }}>{flutterWebUrl}</strong>
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => setShowMobileLinkModal(true)}
                    style={{
                      background: '#10b981',
                      color: '#000',
                      border: 'none',
                      padding: '0.55rem 1.15rem',
                      borderRadius: '8px',
                      fontSize: '0.85rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      boxShadow: '0 2px 10px rgba(16, 185, 129, 0.3)'
                    }}
                  >
                    <span>📷</span> View QR Code & Link
                  </button>
                  <a
                    href="http://localhost:8080"
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      background: 'rgba(255, 62, 62, 0.2)',
                      border: '1px solid #ff3e3e',
                      color: '#fff',
                      padding: '0.55rem 1rem',
                      borderRadius: '8px',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      textDecoration: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <span>📲</span> Open Flutter App (Port 8080)
                  </a>
                </div>
              </div>

              {/* Real MongoDB Dashboard Statistics Cards */}
              {isUser ? (
                <RequestOverviewStats
                  isLoading={isLoading}
                  recentRequests={recentRequests}
                  currentUserId={currentUserId}
                  userId={user?.id}
                  dashboardStats={dashboardStats}
                />
              ) : isDonor ? (
                <DonorOverviewStats
                  isLoading={isLoading}
                  recentRequests={recentRequests}
                  currentUserId={currentUserId}
                  user={user}
                  eligibilityInfo={eligibilityInfo}
                  donationHistory={donationHistory}
                  compatibleBloodCheck={(dGrp, rGrp) => {
                    if (!dGrp || !rGrp) return true;
                    const compat = getBloodCompatibility(dGrp);
                    return compat.donate.includes('All') || compat.donate.split(',').map(s => s.trim()).includes(rGrp);
                  }}
                />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.5rem' }}>
                  <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: '2rem' }}>👥</span>
                    <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Total Donors</h4>
                    <strong style={{ fontSize: '1.8rem', color: '#10b981', display: 'block', marginTop: '0.2rem' }}>
                      {isLoading ? 'Loading data...' : dashboardStats.totalDonors}
                    </strong>
                  </div>

                  <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: '2rem' }}>🏥</span>
                    <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Hospitals & Banks</h4>
                    <strong style={{ fontSize: '1.8rem', color: '#3b82f6', display: 'block', marginTop: '0.2rem' }}>
                      {isLoading ? 'Loading data...' : dashboardStats.totalHospitals}
                    </strong>
                  </div>

                  <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: '2rem' }}>🚨</span>
                    <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Blood Requests</h4>
                    <strong style={{ fontSize: '1.8rem', color: '#ff3e3e', display: 'block', marginTop: '0.2rem' }}>
                      {isLoading ? 'Loading data...' : dashboardStats.totalRequests}
                    </strong>
                  </div>

                  <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: '2rem' }}>🏆</span>
                    <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Completed Donations</h4>
                    <strong style={{ fontSize: '1.8rem', color: '#eab308', display: 'block', marginTop: '0.2rem' }}>
                      {isLoading ? 'Loading data...' : dashboardStats.completedRequests}
                    </strong>
                  </div>
                </div>
              )}

              {/* Role-Specific Quick Actions Cards */}
              {isHospital ? (
                /* HOSPITAL / BLOOD BANK ROLE ACTIONS */
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.5rem' }}>
                  <div
                    onClick={() => { fetchHospitalQueue(); setActiveTab('hospital_portal'); }}
                    style={{ background: '#b91c1c', borderRadius: '16px', padding: '1.75rem 1.5rem', cursor: 'pointer', transition: 'transform 0.2s', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 20px rgba(185, 28, 28, 0.15)' }}
                  >
                    <span style={{ fontSize: '2.3rem' }}>✅</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>CONFIRM DONATIONS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Approve & Issue Certificates</p>
                    </div>
                  </div>
                  <div
                    onClick={() => setActiveTab('blood_stock')}
                    style={{ background: '#2563eb', borderRadius: '16px', padding: '1.75rem 1.5rem', cursor: 'pointer', transition: 'transform 0.2s', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 20px rgba(37, 99, 235, 0.15)' }}
                  >
                    <span style={{ fontSize: '2.3rem' }}>📦</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>BLOOD INVENTORY</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Manage Live Units</p>
                    </div>
                  </div>
                  <div
                    onClick={() => setActiveTab('shortage_map')}
                    style={{ background: '#ea580c', borderRadius: '16px', padding: '1.75rem 1.5rem', cursor: 'pointer', transition: 'transform 0.2s', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 20px rgba(234, 88, 12, 0.15)' }}
                  >
                    <span style={{ fontSize: '2.3rem' }}>📈</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>AI SHORTAGE MAP</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Forecast Stock Risk</p>
                    </div>
                  </div>
                  <div
                    onClick={() => { fetchHospitalQueue(); setActiveTab('hospital_portal'); }}
                    style={{ background: '#15803d', borderRadius: '16px', padding: '1.75rem 1.5rem', cursor: 'pointer', transition: 'transform 0.2s', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 20px rgba(21, 128, 61, 0.15)' }}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🛡️</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>VERIFY DONORS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Review Donor Profiles</p>
                    </div>
                  </div>
                </div>
              ) : isUser ? (
                /* USER ROLE ACTIONS */
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.5rem' }}>
                  {/* Find Nearby Donors Card */}
                  <div 
                    onClick={() => setActiveTab('nearby_donors')}
                    style={{ 
                      background: '#b91c1c', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(185, 28, 28, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>👥</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>FIND NEARBY DONORS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Search & Send Blood Request</p>
                    </div>
                  </div>

                  {/* Request Blood Card */}
                  <div 
                    onClick={() => setActiveTab('request_blood')}
                    style={{ 
                      background: '#ea580c', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(234, 88, 12, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🚨</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>REQUEST BLOOD</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Post Need & AI Match</p>
                    </div>
                  </div>

                  {/* Emergency SOS Card */}
                  <div 
                    onClick={() => setActiveTab('emergency_sos')}
                    style={{ 
                      background: '#7f1d1d', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(127, 29, 29, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem', fontWeight: 'bold', color: '#fff' }}>SOS</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>EMERGENCY SOS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Multi-Channel Dispatch</p>
                    </div>
                  </div>

                  {/* Hospitals & Blood Banks Card */}
                  <div 
                    onClick={() => setActiveTab('blood_banks')}
                    style={{ 
                      background: '#2563eb', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(37, 99, 235, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🏥</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>BLOOD BANKS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Check Nearby Units & Stock</p>
                    </div>
                  </div>
                </div>
              ) : (
                /* DONOR ROLE ACTIONS */
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.5rem' }}>
                  {/* Manage Availability Card */}
                  <div 
                    onClick={() => handleToggleAvailability()}
                    style={{ 
                      background: user?.isAvailable ? '#15803d' : '#854d0e', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(21, 128, 61, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🩸</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>
                        {user?.isAvailable ? 'STATUS: AVAILABLE' : 'STATUS: OFF DUTY'}
                      </h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>
                        {user?.isAvailable ? 'Click to pause alerts' : 'Click to go online'}
                      </p>
                    </div>
                  </div>

                  {/* Incoming Requests Card */}
                  <div 
                    onClick={() => {
                      const el = document.getElementById('donor-incoming-requests-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                      else setActiveTab('notifications');
                    }}
                    style={{ 
                      background: '#b91c1c', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(185, 28, 28, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🚨</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>INCOMING REQUESTS</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>
                        {recentRequests.filter(r => (r.targetDonor === currentUserId || r.targetDonor?._id === currentUserId || r.targetDonor === user?.id || r.targetDonor?._id === user?.id) && r.status === 'Pending').length} Pending Action(s)
                      </p>
                    </div>
                  </div>

                  {/* Active Donation Commitment Card */}
                  <div 
                    onClick={() => {
                      const el = document.getElementById('donor-active-donation-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                      else setActiveTab('live_map');
                    }}
                    style={{ 
                      background: '#ea580c', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(234, 88, 12, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>🤝</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>ACTIVE DONATION</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>
                        {eligibilityInfo?.hasActiveCommitment ? 'View accepted commitment' : 'Track active donation status'}
                      </p>
                    </div>
                  </div>

                  {/* Live GPS & Profile Settings Card */}
                  <div 
                    onClick={() => setActiveTab('edit_profile')}
                    style={{ 
                      background: '#2563eb', 
                      borderRadius: '16px', 
                      padding: '1.75rem 1.5rem', 
                      cursor: 'pointer', 
                      transition: 'transform 0.2s', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '1rem',
                      boxShadow: '0 4px 20px rgba(37, 99, 235, 0.15)'
                    }}
                    onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-4px)'}
                    onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                  >
                    <span style={{ fontSize: '2.3rem' }}>📍</span>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>GPS & PROFILE</h3>
                      <p style={{ fontSize: '0.8rem', opacity: 0.9, margin: '0.2rem 0 0 0' }}>Update location & consent</p>
                    </div>
                  </div>
                </div>
              )}

              {/* DESKTOP ANALYTICS & COOLDOWN OVERVIEW CHARTS */}
              <DesktopAnalyticsCharts
                isDonor={isDonor}
                recentRequests={recentRequests}
                requestHistory={requestHistory}
                donationHistory={donationHistory}
                eligibilityInfo={eligibilityInfo}
                inventory={inventory}
              />

              {/* ROLE-SPECIFIC REQUESTS SECTIONS */}

              {/* USER ROLE: SHOW THEIR OWN SENT REQUESTS, ASSIGNED DONOR DETAILS & REQUEST HISTORY */}
              {isUser && (
                <RequestOverviewSections
                  recentRequests={recentRequests}
                  currentUserId={currentUserId}
                  userId={user?.id}
                  matchedDonors={matchedDonors}
                  matchedRequestMeta={matchedRequestMeta}
                  isMatchingLoading={isMatchingLoading}
                  onRefreshMatches={(reqId) => fetchMatchedDonorsForRequest(reqId, 'overview')}
                  onOpenMatchedDonorsModal={(req) => {
                    setActiveRequestForDonors(req);
                    fetchMatchedDonorsForRequest(req._id || req.id, 'modal');
                  }}
                  onOpenPatientConfirmModal={(req, mode = 'confirm') => {
                    setPatientConfirmTarget({ request: req, mode });
                  }}
                  onNavigateTab={(tabId) => {
                    setActiveTab(tabId);
                    setActiveNavId(tabId);
                  }}
                  requestHistory={requestHistory}
                  onConfirmRequesterCompletion={(reqId) => {
                    const target = recentRequests.find((r) => (r._id || r.id) === reqId) || { _id: reqId };
                    setPatientConfirmTarget({ request: target, mode: 'confirm' });
                  }}
                  onViewHistoryRequestDetails={(req, assignedDonorObj) => {
                    setSelectedHistoryRequest({
                      ...req,
                      _resolvedDonor: assignedDonorObj || req.acceptedDonor || req.targetDonor || null
                    });
                  }}
                  onCancelRequest={handleCancelRequest}
                  onChatDonor={(donorObj) => setActiveDonorForMsg(donorObj)}
                  onTrackRequest={(req, donorObj) => {
                    setSimRequestId(req._id || req.id);
                    setSimRequest(req);
                    setSimStatus(req.status || 'Pending');
                    setSimDonor(donorObj);
                    if (req.status === 'Pending') {
                      fetchMatchedDonorsForRequest(req._id || req.id, 'overview');
                    }
                    setActiveTab('request_tracking');
                    setActiveNavId('request_tracking');
                  }}
                />
              )}

              {/* DONOR ROLE: OVERVIEW SECTIONS (ELIGIBILITY, ACTIVE DONATION, INCOMING REQUESTS, HISTORY) */}
              {isDonor && (
                <DonorOverviewSections
                  user={user}
                  isDonor={isDonor}
                  currentUserId={currentUserId}
                  eligibilityInfo={eligibilityInfo}
                  recentRequests={recentRequests}
                  donationHistory={donationHistory}
                  unsuccessfulHistory={unsuccessfulHistory}
                  certificates={certificates}
                  achievements={achievements}
                  gpsLat={gpsLat}
                  gpsLon={gpsLon}
                  donorActionBanner={donorActionBanner}
                  onDismissBanner={() => setDonorActionBanner(null)}
                  submittingRequestId={submittingRequestId}
                  isSharingLiveLocation={isSharingLiveLocation}
                  locationPermissionError={locationPermissionError}
                  onStartLocationSharing={startLiveLocationSharing}
                  onStopLocationSharing={stopLiveLocationSharing}
                  onNavigateTab={(tabId) => {
                    setActiveTab(tabId);
                    setActiveNavId(tabId);
                  }}
                  onToggleAvailability={handleToggleAvailability}
                  onTriggerReminder={handleTriggerReminder}
                  onRequestVerification={handleRequestVerification}
                  onAcceptRequest={handleAcceptBloodRequest}
                  onRespondRequest={handleDonorRespond}
                  onCancelRequest={handleCancelRequest}
                  onOpenRequestDetails={(req) => setSelectedRequestForDetails(req)}
                  onChatRequester={(requesterObj) => setActiveDonorForMsg(requesterObj)}
                  onTrackActiveDonation={(req) => {
                    setSimRequestId(req._id || req.id);
                    setSimRequest(req);
                    setSimStatus(req.status || 'Accepted');
                    setSimDonor(user);
                    setActiveTab('request_tracking');
                    setActiveNavId('request_tracking');
                  }}
                  onSelectCertificate={(cert) => setSelectedCertificate(cert)}
                  getBloodCompatibility={getBloodCompatibility}
                />
              )}

              {/* End to End Scenario Simulation Card */}
              <div style={{ 
                background: 'rgba(234, 179, 8, 0.1)', 
                border: '1px solid rgba(234, 179, 8, 0.3)', 
                borderRadius: '16px', 
                padding: '2rem', 
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center' 
              }}>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <div style={{ background: 'rgba(234, 179, 8, 0.2)', padding: '0.75rem', borderRadius: '12px' }}>
                    <span style={{ fontSize: '1.8rem' }}>🔄</span>
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.2rem', fontWeight: 'bold', margin: 0, color: '#fef08a' }}>
                      Run End-to-End Persona Test Scenario
                    </h3>
                    <p style={{ fontSize: '0.9rem', color: '#d97706', margin: '0.25rem 0 0 0' }}>
                      Automates Person A Requesting Blood → Person B Accepting → Request Tracking → Hospital Confirmation → Certificate & Cooldown update
                    </p>
                  </div>
                </div>
                <button 
                  onClick={runSimulation}
                  disabled={simulating}
                  style={{ 
                    background: '#ea580c', 
                    color: '#fff', 
                    border: 'none', 
                    padding: '0.8rem 1.8rem', 
                    borderRadius: '8px', 
                    fontWeight: 'bold', 
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(234, 88, 12, 0.3)'
                  }}
                >
                  {simulating ? 'Running Simulation...' : 'Run Simulation →'}
                </button>
              </div>

            </div>
          )}

          {/* REAL NOTIFICATIONS CENTER VIEW */}
          {activeTab === 'notifications' && (
            <div style={{ maxWidth: '900px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h2 style={{ fontSize: '2rem', margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span>🔔</span> Notifications Center
                  </h2>
                  <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.95rem' }}>
                    Real-time MongoDB notification feed for incoming blood requests, acceptor updates, and status alerts.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  <button 
                    className="btn-secondary" 
                    onClick={markNotificationsRead}
                    style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <span>✓</span> Mark All as Read
                  </button>
                  <button 
                    className="btn-secondary" 
                    onClick={fetchNotifications}
                    style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
                  >
                    🔄 Refresh
                  </button>
                </div>
              </div>

              {/* Notification Cards Feed */}
              {notifications.length === 0 ? (
                <div style={{ background: '#121620', borderRadius: '16px', padding: '3rem 2rem', textAlign: 'center', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <span style={{ fontSize: '3rem', display: 'block', marginBottom: '1rem' }}>🔕</span>
                  <h3 style={{ fontSize: '1.3rem', color: '#fff', margin: 0 }}>No Notifications Available</h3>
                  <p style={{ color: '#9ca3af', fontSize: '0.95rem', marginTop: '0.5rem' }}>
                    When a User sends you a blood request, or a Donor accepts/rejects your request, real notifications will appear here.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {notifications.map((notif) => {
                    const req = notif.request;
                    const isUnread = !notif.isRead;
                    const isBloodRequest = notif.type === 'BLOOD_REQUEST';
                    const isAccepted = notif.type === 'REQUEST_ACCEPTED';
                    const isRejected = notif.type === 'REQUEST_REJECTED';
                    const isCancelled = notif.type === 'REQUEST_CANCELLED';
                    const isConfirmed = notif.type === 'DONATION_CONFIRMED';
                    const isRestored = notif.type === 'ELIGIBILITY_RESTORED';
                    const isReminder = notif.type === 'NEXT_DONATION_REMINDER';
                    const isVerified = notif.type === 'DONOR_VERIFIED';

                    return (
                      <div 
                        key={notif._id} 
                        style={{ 
                          background: isUnread ? '#1a202c' : '#121620', 
                          border: isUnread ? '1px solid rgba(255, 62, 62, 0.4)' : '1px solid rgba(255,255,255,0.05)', 
                          borderRadius: '16px', 
                          padding: '1.75rem', 
                          display: 'flex', 
                          flexDirection: 'column', 
                          gap: '1.2rem',
                          boxShadow: isUnread ? '0 4px 20px rgba(255, 62, 62, 0.15)' : 'none',
                          position: 'relative'
                        }}
                      >
                        <div style={{ position: 'absolute', top: '1.25rem', right: '1.25rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          {isUnread ? (
                            <>
                              <span style={{ background: '#ff3e3e', color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '0.15rem 0.5rem', borderRadius: '999px' }}>
                                NEW UNREAD
                              </span>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  markSingleNotificationRead(notif._id);
                                }}
                                style={{ background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)', color: '#9ca3af', fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '999px', cursor: 'pointer' }}
                              >
                                ✓ Mark Read
                              </button>
                            </>
                          ) : (
                            <span style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '999px' }}>
                              ✓ READ
                            </span>
                          )}
                        </div>

                        {/* Top Header */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                          <div style={{ 
                            width: '48px', 
                            height: '48px', 
                            borderRadius: '12px', 
                            background: isBloodRequest ? 'rgba(239, 68, 68, 0.15)' : (isAccepted || isConfirmed || isRestored) ? 'rgba(16, 185, 129, 0.15)' : (isReminder || isVerified) ? 'rgba(0, 210, 255, 0.15)' : 'rgba(156, 163, 175, 0.15)',
                            display: 'flex', 
                            justifyContent: 'center', 
                            alignItems: 'center', 
                            fontSize: '1.5rem' 
                          }}>
                            {isBloodRequest ? '🚨' : isAccepted ? '✅' : isCancelled ? '🚫' : isConfirmed ? '📜' : isRestored ? '🎉' : isReminder ? '⏰' : isVerified ? '🛡️' : isRejected ? '❌' : '🔔'}
                          </div>

                          <div>
                            <h3 style={{ fontSize: '1.2rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>
                              {notif.title}
                            </h3>
                            <span style={{ fontSize: '0.8rem', color: '#9ca3af' }}>
                              🕒 {new Date(notif.createdAt).toLocaleDateString()} at {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </div>

                        {/* Message */}
                        <p style={{ margin: 0, fontSize: '0.95rem', color: '#d1d5db', lineHeight: 1.5 }}>
                          {notif.message}
                        </p>

                        {/* Embedded Request Details Card if present */}
                        {req && (
                          <div style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                            
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                                <span style={{ background: '#b91c1c', color: '#fff', padding: '0.2rem 0.7rem', borderRadius: '6px', fontWeight: 900, fontSize: '1rem' }}>
                                  {req.bloodGroup}
                                </span>
                                <div>
                                  <strong style={{ color: '#fff', fontSize: '1.05rem' }}>Requester: {req.patientName || notif.sender?.name || 'Emergency Patient'}</strong>
                                  <span style={{ display: 'block', fontSize: '0.8rem', color: '#9ca3af' }}>📞 Contact Phone: {req.contactPhone || notif.sender?.phone || 'Available'}</span>
                                </div>
                              </div>

                              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <span style={{ background: req.urgency === 'Critical' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(234, 179, 8, 0.2)', color: req.urgency === 'Critical' ? '#f87171' : '#facc15', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                  🚨 Urgency: {req.urgency || 'Normal'}
                                </span>
                                <span style={{ background: '#1e293b', color: '#00d2ff', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                  Status: {req.status}
                                </span>
                              </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', fontSize: '0.85rem', color: '#9ca3af', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '0.75rem' }}>
                              <div>🏥 <strong>Hospital / Location:</strong> <span style={{ color: '#fff' }}>{req.hospitalName}</span></div>
                              <div>📦 <strong>Units Required:</strong> <span style={{ color: '#fff' }}>{req.unitsRequired} unit(s)</span></div>
                              {req.additionalDetails && (
                                <div style={{ gridColumn: '1 / -1' }}>📝 <strong>Emergency Notes:</strong> <span style={{ color: '#fff' }}>{req.additionalDetails}</span></div>
                              )}
                            </div>

                            {/* ACCEPT and REJECT Action Buttons ONLY for assigned Donor (never for User role) */}
                            {isDonor && (!req.targetDonor || req.targetDonor === currentUserId || req.targetDonor?._id === currentUserId || req.targetDonor === user?.id || req.targetDonor?._id === user?.id) && req.status === 'Pending' && (
                              <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1rem' }}>
                                <button
                                  onClick={() => handleDonorRespond(req._id, 'accept')}
                                  style={{
                                    flex: 2,
                                    background: '#10b981',
                                    color: '#fff',
                                    border: 'none',
                                    padding: '0.75rem 1.25rem',
                                    borderRadius: '8px',
                                    fontWeight: 'bold',
                                    fontSize: '0.95rem',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    boxShadow: '0 4px 15px rgba(16, 185, 129, 0.3)'
                                  }}
                                >
                                  <span>❤️</span> ACCEPT BLOOD REQUEST
                                </button>

                                <button
                                  onClick={() => handleDonorRespond(req._id, 'reject')}
                                  style={{
                                    flex: 1,
                                    background: 'transparent',
                                    color: '#ef4444',
                                    border: '1px solid #ef4444',
                                    padding: '0.75rem 1.25rem',
                                    borderRadius: '8px',
                                    fontWeight: 'bold',
                                    fontSize: '0.95rem',
                                    cursor: 'pointer'
                                  }}
                                >
                                  <span>✕</span> REJECT
                                </button>
                              </div>
                            )}

                            {req.status === 'Accepted' && (
                              <div style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.3)', color: '#10b981', padding: '0.6rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', textAlign: 'center', marginTop: '0.5rem' }}>
                                ✓ REQUEST ACCEPTED — Donor and Requester matched! Contact phone: {req.contactPhone}
                              </div>
                            )}

                            {req.status === 'Rejected' && (
                              <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', color: '#ef4444', padding: '0.6rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', textAlign: 'center', marginTop: '0.5rem' }}>
                                ✕ REQUEST REJECTED
                              </div>
                            )}

                          </div>
                        )}

                      </div>
                    );
                  })}
                </div>
              )}

            </div>
          )}

          {/* 2. REQUEST BLOOD VIEW (Request Blood Users only) */}
          {isUser && activeTab === 'request_blood' && (
            <SubmitBloodRequestForm
              reqBloodGroup={reqBloodGroup}
              setReqBloodGroup={setReqBloodGroup}
              reqUnits={reqUnits}
              setReqUnits={setReqUnits}
              reqUrgency={reqUrgency}
              setReqUrgency={setReqUrgency}
              reqHospitalName={reqHospitalName}
              setReqHospitalName={setReqHospitalName}
              reqAddress={reqAddress}
              setReqAddress={setReqAddress}
              reqPhone={reqPhone}
              setReqPhone={setReqPhone}
              reqReason={reqReason}
              setReqReason={setReqReason}
              reqLocationLat={reqLocationLat}
              reqLocationLon={reqLocationLon}
              reqLocationStatus={reqLocationStatus}
              isLocatingReqGps={isLocatingReqGps}
              showManualReqMap={showManualReqMap}
              setShowManualReqMap={setShowManualReqMap}
              captureRequestGpsLocation={captureRequestGpsLocation}
              reqLocationConsent={reqLocationConsent}
              setReqLocationConsent={setReqLocationConsent}
              submitRequestForm={submitRequestForm}
              isSubmittingRequest={isSubmittingRequest}
            />
          )}

          {/* 3. REQUEST TRACKING VIEW */}
          {activeTab === 'request_tracking' && (
            <RequestTrackingView
              simRequest={simRequest}
              simRequestId={simRequestId}
              simStatus={simStatus}
              simDonor={simDonor}
              simMessage={simMessage}
              recentRequests={recentRequests}
              currentUserId={currentUserId}
              user={user}
              isDonor={isDonor}
              trackingData={activeTrackingData}
              isSharingLiveLocation={isSharingLiveLocation}
              locationPermissionError={locationPermissionError}
              onStartLocationSharing={startLiveLocationSharing}
              onStopLocationSharing={stopLiveLocationSharing}
              matchedDonors={matchedDonors}
              isMatchingLoading={isMatchingLoading}
              onRefreshMatches={(reqId) => fetchMatchedDonorsForRequest(reqId, 'overview')}
              setActiveDonorForMsg={setActiveDonorForMsg}
            />
          )}

          {/* 4. EMERGENCY SOS VIEW (Request Blood Users only) */}
          {isUser && activeTab === 'emergency_sos' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem', maxWidth: '800px', margin: '0 auto', textAlign: 'center' }}>
              <div>
                <h2 style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🚨 EMERGENCY SOS DISPATCH</h2>
                <p style={{ color: '#9ca3af', fontSize: '1.1rem' }}>
                  One-tap trigger alerts nearby compatible donors, emergency hospitals, blood banks, and contacts in real time.
                </p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', margin: '1.5rem 0' }}>
                <button 
                  onClick={() => setSosActive(!sosActive)}
                  style={{
                    width: '240px',
                    height: '240px',
                    borderRadius: '50%',
                    background: 'radial-gradient(circle, #ef4444 0%, #b91c1c 100%)',
                    border: '8px solid rgba(239, 68, 68, 0.2)',
                    boxShadow: sosActive ? '0 0 50px rgba(239, 68, 68, 0.7)' : '0 10px 30px rgba(185, 28, 28, 0.4)',
                    color: '#fff',
                    fontSize: '1.4rem',
                    fontWeight: 900,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.3s'
                  }}
                >
                  <span>🚨</span>
                  {sosActive ? 'ACTIVE' : 'PRESS FOR EMERGENCY SOS'}
                </button>
              </div>

              {sosActive && (
                <div style={{ 
                  background: 'rgba(239, 68, 68, 0.08)', 
                  border: '1px solid rgba(239, 68, 68, 0.3)', 
                  borderRadius: '16px', 
                  padding: '2rem', 
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem',
                  boxShadow: '0 8px 32px rgba(239,68,68,0.1)'
                }}>
                  <div style={{ background: '#ef4444', color: '#fff', padding: '0.3rem 0.8rem', borderRadius: '4px', display: 'inline-block', fontWeight: 'bold', width: 'fit-content', fontSize: '0.8rem' }}>
                    EMERGENCY SOS ACTIVE
                  </div>
                  <h3 style={{ fontSize: '1.25rem', margin: 0 }}>
                    📍 Blood Needed Here: Jubilee Hills Emergency Trauma Center
                  </h3>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1rem' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.75rem', color: '#9ca3af' }}>DONORS NOTIFIED</span>
                      <strong style={{ fontSize: '1.3rem', color: '#f87171' }}>{sosStats.donorsNotified}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.75rem', color: '#9ca3af' }}>HOSPITALS ALERTED</span>
                      <strong style={{ fontSize: '1.3rem', color: '#f87171' }}>{sosStats.hospitalsAlerted}</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.75rem', color: '#9ca3af' }}>STATUS</span>
                      <strong style={{ fontSize: '1.3rem', color: '#f87171' }}>ICE Contacts Texted</strong>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.75rem', color: '#9ca3af' }}>NEAREST MATCHED DONOR</span>
                      <strong style={{ fontSize: '1.3rem', color: '#10b981' }}>{sosStats.donorDistance} away (ETA {sosStats.donorEta})</strong>
                    </div>
                  </div>
                </div>
              )}

            </div>
          )}

          {/* 5. DONATE BLOOD PORTAL VIEW (Donors only) */}
          {isDonor && activeTab === 'donate_blood' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '900px', margin: '0 auto' }}>
              <div>
                <h2 style={{ fontSize: '2rem', margin: 0 }}>🩸 Blood Donation Portal</h2>
                
                {/* Real MongoDB Eligible Status Banner */}
                <div style={{
                  background: eligibilityInfo?.isEligible !== false ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.12)',
                  border: eligibilityInfo?.isEligible !== false ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.35)',
                  borderRadius: '12px',
                  padding: '1.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  color: eligibilityInfo?.isEligible !== false ? '#10b981' : '#fcd34d',
                  marginTop: '1rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                    <span style={{ fontSize: '1.5rem' }}>{eligibilityInfo?.isEligible !== false ? '✓' : '⏳'}</span>
                    <div>
                      <strong>
                        {eligibilityInfo?.statusLabel || 'Checking Eligibility...'}{' '}
                        {eligibilityInfo?.lastDonationDate
                          ? `• Last donation: ${new Date(eligibilityInfo.lastDonationDate).toISOString().split('T')[0]}`
                          : '• No prior donation recorded'}
                      </strong>
                      <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', opacity: 0.9 }}>
                        {eligibilityInfo?.reasons?.length > 0
                          ? eligibilityInfo.reasons[0]
                          : eligibilityInfo?.reminder || 'Cleared under Indian whole blood donation guidelines (90d Male / 120d Female).'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={handleTriggerReminder}
                    style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.4)', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    ⏰ Next Donation Reminder
                  </button>
                </div>
              </div>

              {/* Three steps booking grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1.5rem', marginTop: '1rem' }}>
                
                {/* Step 1 */}
                <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem 1.5rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '260px' }}>
                  <div>
                    <h3 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold' }}>Step 1: Smart Eligibility Check</h3>
                    <p style={{ fontSize: '0.85rem', color: '#9ca3af', margin: '1rem 0 0 0', lineHeight: 1.5 }}>
                      Evaluate age (18-65), weight (&ge;45 kg), gender cooldown (90d Male / 120d Female), and active commitments.
                    </p>
                  </div>
                  <button 
                    onClick={() => setShowEligibilityChecker(!showEligibilityChecker)}
                    style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.75rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    {showEligibilityChecker ? 'Hide Eligibility Form' : 'Run Eligibility Screening'}
                  </button>
                </div>

                {/* Step 2 */}
                <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem 1.5rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '260px' }}>
                  <div>
                    <h3 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold' }}>Step 2: AI Medical Report Analysis</h3>
                    <p style={{ fontSize: '0.85rem', color: '#9ca3af', margin: '1rem 0 0 0', lineHeight: 1.5 }}>
                      Select lab report document (PDF/JPG) from device storage for AI parsing of biomarkers.
                    </p>
                    {reportFileName && (
                      <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: '#10b981', fontWeight: 'bold' }}>
                        🟢 Selected: {reportFileName} ({reportFileSize})
                      </div>
                    )}
                  </div>
                  <button 
                    onClick={() => setActiveTab('report')}
                    style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.75rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    {reportFileName ? 'Review & Upload Document' : 'Select Document File'}
                  </button>
                </div>

                {/* Step 3 */}
                <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem 1.5rem', borderRadius: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '260px' }}>
                  <div>
                    <h3 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold' }}>Step 3: Book Donation Appointment</h3>
                    <p style={{ fontSize: '0.85rem', color: '#9ca3af', margin: '0.5rem 0 0 0', lineHeight: 1.4 }}>
                      Select Donation Center & Type:
                    </p>
                    <select id="donation-hospital-select" style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.5rem', borderRadius: '6px', width: '100%', marginTop: '0.4rem', fontSize: '0.85rem' }}>
                      {dbCenters.length > 0 ? (
                        dbCenters.map(center => (
                          <option key={center.id || center._id} value={center.id || center._id}>
                            {center.name} ({center.distance} km) - {center.type}
                          </option>
                        ))
                      ) : (
                        <option value="">No hospital centers available</option>
                      )}
                    </select>
                    <select value={selectedAppointmentType} onChange={e => setSelectedAppointmentType(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.45rem', borderRadius: '6px', width: '100%', marginTop: '0.4rem', fontSize: '0.8rem' }}>
                      <option value="Whole Blood">Whole Blood</option>
                      <option value="Platelets">Platelets</option>
                      <option value="Plasma">Plasma</option>
                      <option value="Double Red Cells">Double Red Cells</option>
                    </select>
                  </div>
                  <button 
                    onClick={() => {
                      const sel = document.getElementById('donation-hospital-select');
                      const hospitalId = sel ? sel.value : (dbCenters[0]?.id || dbCenters[0]?._id);
                      if (!hospitalId) {
                        alert('No hospital center selected.');
                        return;
                      }
                      const dateStr = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
                      handleBookAppointment(hospitalId, dateStr);
                    }}
                    disabled={eligibilityInfo && !eligibilityInfo.isEligible}
                    style={{
                      background: (eligibilityInfo && !eligibilityInfo.isEligible) ? '#374151' : '#10b981',
                      color: '#fff',
                      border: 'none',
                      padding: '0.75rem',
                      borderRadius: '8px',
                      fontWeight: 'bold',
                      cursor: (eligibilityInfo && !eligibilityInfo.isEligible) ? 'not-allowed' : 'pointer',
                      marginTop: '0.6rem'
                    }}
                  >
                    {eligibilityInfo && !eligibilityInfo.isEligible ? 'Ineligible / Active Commitment' : 'Confirm Appointment'}
                  </button>
                </div>

              </div>

              {/* Interactive Smart Donor Eligibility Checker Panel */}
              {showEligibilityChecker && (
                <div style={{ background: '#121620', border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '16px', padding: '1.75rem' }}>
                  <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.25rem', color: '#fff' }}>🩺 Smart Donor Eligibility Checker (Indian NBTC Guidelines)</h3>
                  <form onSubmit={handleRunEligibilityCheck} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Gender (Cooldown Rule)</label>
                      <select value={eligForm.gender} onChange={e => setEligForm({ ...eligForm, gender: e.target.value })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }}>
                        <option value="Male">Male (90 Days)</option>
                        <option value="Female">Female (120 Days)</option>
                        <option value="Other">Other (90 Days)</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Age (18-65 yrs)</label>
                      <input type="number" value={eligForm.age} onChange={e => setEligForm({ ...eligForm, age: parseInt(e.target.value, 10) || 0 })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }} required />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Weight (&ge; 45 kg)</label>
                      <input type="number" value={eligForm.weight} onChange={e => setEligForm({ ...eligForm, weight: parseInt(e.target.value, 10) || 0 })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }} required />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Hemoglobin (g/dL)</label>
                      <input type="number" step="0.1" value={eligForm.hemoglobin} onChange={e => setEligForm({ ...eligForm, hemoglobin: e.target.value })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Last Donation Date</label>
                      <input type="date" value={eligForm.lastDonationDate} onChange={e => setEligForm({ ...eligForm, lastDonationDate: e.target.value })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.3rem' }}>Donation Type</label>
                      <select value={eligForm.donationType} onChange={e => setEligForm({ ...eligForm, donationType: e.target.value })} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.55rem', borderRadius: '6px', width: '100%' }}>
                        <option value="Whole Blood">Whole Blood</option>
                        <option value="Platelets">Platelets</option>
                        <option value="Plasma">Plasma</option>
                        <option value="Double Red Cells">Double Red Cells</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.2rem' }}>
                      <input type="checkbox" id="recent-illness-chk" checked={eligForm.recentIllness} onChange={e => setEligForm({ ...eligForm, recentIllness: e.target.checked })} />
                      <label htmlFor="recent-illness-chk" style={{ fontSize: '0.8rem', color: '#d1d5db' }}>Recent Fever / Illness</label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                      <button type="submit" className="btn-primary" style={{ width: '100%', padding: '0.6rem' }}>Check & Save Eligibility</button>
                    </div>
                  </form>

                  {eligCheckResult && (
                    <div style={{
                      marginTop: '1rem',
                      padding: '1rem',
                      borderRadius: '10px',
                      background: eligCheckResult.isEligible ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                      border: eligCheckResult.isEligible ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)'
                    }}>
                      <strong style={{ color: eligCheckResult.isEligible ? '#10b981' : '#f87171' }}>
                        {eligCheckResult.isEligible ? '✅ ELIGIBLE TO DONATE' : `⚠️ ${eligCheckResult.statusLabel}`}
                      </strong>
                      <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.85rem', color: '#d1d5db' }}>
                        {eligCheckResult.reasons?.length > 0 ? eligCheckResult.reasons.join(' • ') : eligCheckResult.reminder}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Scheduled Appointments Tracking Board for User */}
              <div style={{ marginTop: '2.5rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '2.5rem' }}>
                <h3 style={{ fontSize: '1.4rem', marginBottom: '1.25rem', color: '#00d2ff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>📅</span> Your Scheduled Donation Appointments
                </h3>
                {appointments.length === 0 ? (
                  <p style={{ color: '#9ca3af', fontSize: '0.95rem' }}>No scheduled donation appointments found. Book one above to get started!</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1.5rem' }}>
                    {appointments.map((apt) => (
                      <div key={apt._id} style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '1.25rem', position: 'relative' }}>
                        <div style={{ position: 'absolute', top: '1rem', right: '1rem', background: '#3b82f6', color: '#fff', fontSize: '0.75rem', padding: '0.2rem 0.6rem', borderRadius: '4px', fontWeight: 'bold' }}>
                          {apt.status}
                        </div>
                        <h4 style={{ fontSize: '1.1rem', margin: '0 0 0.5rem 0', fontWeight: 'bold', color: '#fff' }}>
                          {apt.hospital?.name || apt.hospitalName || 'Authorized Center'}
                        </h4>
                        <p style={{ fontSize: '0.85rem', color: '#9ca3af', margin: '0.25rem 0' }}>🩸 {apt.bloodGroup} • {apt.donationType || 'Whole Blood'}</p>
                        <p style={{ fontSize: '0.85rem', color: '#9ca3af', margin: '0.25rem 0' }}>📍 {apt.hospital?.address || 'Hyderabad'}</p>
                        <p style={{ fontSize: '0.9rem', color: '#10b981', marginTop: '0.75rem', fontWeight: 'bold' }}>
                          🕒 {new Date(apt.donationDate).toLocaleDateString()} at {new Date(apt.donationDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Real MongoDB Donation History */}
              <div style={{ marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '2rem' }}>
                <h3 style={{ fontSize: '1.4rem', marginBottom: '1rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>📜</span> Your Blood Donation History ({donationHistory.length})
                </h3>
                {donationHistory.length === 0 ? (
                  <p style={{ color: '#9ca3af', fontSize: '0.95rem' }}>No donation records found yet in MongoDB.</p>
                ) : (
                  <div style={{ background: '#121620', borderRadius: '12px', padding: '1rem', border: '1px solid rgba(255,255,255,0.05)', overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Hospital</th>
                          <th>Blood Group</th>
                          <th>Donation Type</th>
                          <th>Status</th>
                          <th>Certificate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {donationHistory.map(don => (
                          <tr key={don._id}>
                            <td>{new Date(don.donationDate).toLocaleDateString()}</td>
                            <td>{don.hospitalName || don.hospital?.name || 'Authorized Hospital'}</td>
                            <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{don.bloodGroup}</td>
                            <td>{don.donationType || 'Whole Blood'}</td>
                            <td><span className={`status-tag status-${(don.status || 'completed').toLowerCase()}`}>{don.status}</span></td>
                            <td>
                              {don.certificateIssued ? (
                                <button
                                  onClick={() => setSelectedCertificate({
                                    certificateId: don.certificateId || `LLAI-CERT-${don._id.slice(-6).toUpperCase()}`,
                                    donorName: user?.name || 'Donor',
                                    bloodGroup: don.bloodGroup,
                                    donationType: don.donationType || 'Whole Blood',
                                    units: don.units || 1,
                                    hospitalName: don.hospitalName || don.hospital?.name || 'Authorized Hospital',
                                    donationDate: don.donationDate,
                                    nextEligibleDate: don.nextEligibleDate
                                  })}
                                  style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.3rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                  📜 View Certificate
                                </button>
                              ) : 'Pending'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* 6. NEARBY DONORS VIEW (Non-Donor / Request Blood Users) */}
          {!isDonor && activeTab === 'nearby_donors' && (
            <NearbyDonorsView
              gpsLat={gpsLat}
              gpsLon={gpsLon}
              fetchCurrentGpsLocation={fetchCurrentGpsLocation}
              donorFilterGroup={donorFilterGroup}
              setDonorFilterGroup={setDonorFilterGroup}
              donorMaxDistance={donorMaxDistance}
              setDonorMaxDistance={setDonorMaxDistance}
              donorSearch={donorSearch}
              setDonorSearch={setDonorSearch}
              donorOnlyAvailable={donorOnlyAvailable}
              setDonorOnlyAvailable={setDonorOnlyAvailable}
              isLoading={isLoading}
              dbDonors={dbDonors}
              user={user}
              recentRequests={recentRequests}
              calcDistanceKm={calcDistanceKm}
              getBloodCompatibility={getBloodCompatibility}
              setSelectedDonorForRequest={setSelectedDonorForRequest}
              setDirectReqPhone={setDirectReqPhone}
              setSendRequestModalOpen={setSendRequestModalOpen}
              setActiveDonorForMsg={setActiveDonorForMsg}
              setActiveDonorForRoute={setActiveDonorForRoute}
            />
          )}

          {/* 7. NEARBY BLOOD REQUESTS VIEW (Donors only) */}
          {isDonor && activeTab === 'nearby_requests' && (
            <DonorNearbyRequestsView
              gpsLat={gpsLat}
              gpsLon={gpsLon}
              fetchCurrentGpsLocation={captureAndSaveProfileGps}
              requestUrgencyFilter={requestUrgencyFilter}
              setRequestUrgencyFilter={setRequestUrgencyFilter}
              requestMaxDistance={requestMaxDistance}
              setRequestMaxDistance={setRequestMaxDistance}
              isLoading={isLoading}
              recentRequests={recentRequests}
              user={user}
              currentUserId={currentUserId}
              isDonor={isDonor}
              eligibilityInfo={eligibilityInfo}
              donorActionBanner={donorActionBanner}
              onDismissBanner={() => setDonorActionBanner(null)}
              submittingRequestId={submittingRequestId}
              getBloodCompatibility={getBloodCompatibility}
              onAcceptRequest={handleAcceptBloodRequest}
              onRespondRequest={handleDonorRespond}
              onToggleAvailability={handleToggleAvailability}
              onOpenRequestDetails={(req) => setSelectedRequestForDetails(req)}
              onChatRequester={(requesterObj) => setActiveDonorForMsg(requesterObj)}
            />
          )}

          {/* 8. LIVE BLOOD MAP VIEW */}
          {activeTab === 'live_map' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h2 style={{ fontSize: '1.8rem', margin: 0 }}>🗺️ Live Blood Coordination Map</h2>
                  <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.95rem' }}>
                    Interactive Leaflet view showing live emergency requests, active donors, hospitals, and blood banks.
                  </p>
                </div>

                {/* Layer Toggle Pills */}
                <div style={{ display: 'flex', gap: '0.5rem', background: '#121620', padding: '0.4rem 0.8rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.05)' }}>
                  {[
                    { key: 'requests', label: '🚨 Requests', color: '#ff3e3e' },
                    ...(!isDonor ? [{ key: 'donors', label: '🟢 Donors', color: '#10b981' }] : []),
                    { key: 'hospitals', label: '🏥 Hospitals', color: '#3b82f6' },
                    { key: 'bloodBanks', label: '🏦 Blood Banks', color: '#eab308' }
                  ].map(l => (
                    <button 
                      key={l.key}
                      onClick={() => setLiveMapLayers(prev => ({ ...prev, [l.key]: !prev[l.key] }))}
                      style={{ 
                        background: liveMapLayers[l.key] ? l.color : 'transparent', 
                        color: liveMapLayers[l.key] ? '#fff' : '#9ca3af',
                        border: 'none', 
                        padding: '0.3rem 0.7rem', 
                        borderRadius: '6px', 
                        fontSize: '0.8rem', 
                        fontWeight: 'bold', 
                        cursor: 'pointer' 
                      }}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              <div id="live-blood-map" style={{ height: '560px', width: '100%', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 8px 30px rgba(0,0,0,0.5)' }}></div>
            </div>
          )}

          {/* 9. NEARBY HOSPITALS & BLOOD BANKS VIEW */}
          {activeTab === 'blood_banks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h2 style={{ fontSize: '1.8rem', margin: 0 }}>🏥 Nearby Hospitals &amp; Blood Banks</h2>
                  <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.92rem' }}>
                    {centerMeta?.userReadableAddress
                      ? `Searching around ${centerMeta.userReadableAddress} (${centerRadius} km radius)`
                      : 'Real hospitals, blood banks, and donation centres near your actual GPS coordinates.'}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button className="btn-secondary" onClick={fetchCurrentGpsLocation} style={{ padding: '0.5rem 0.95rem', fontSize: '0.85rem' }}>
                    📍 Refresh GPS ({gpsLat}, {gpsLon})
                  </button>
                  <button className="btn-primary" onClick={() => fetchDbCenters({ refresh: true })} disabled={centerLoading} style={{ padding: '0.5rem 0.95rem', fontSize: '0.85rem' }}>
                    {centerLoading ? 'Searching...' : '🔄 Refresh Centers'}
                  </button>
                </div>
              </div>

              {/* Search, Radius & Facility Type Controls */}
              <div className="ll-panel" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.9rem', alignItems: 'end' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Search Hospital / Blood Bank</label>
                  <input
                    type="text"
                    value={centerSearch}
                    onChange={(e) => setCenterSearch(e.target.value)}
                    placeholder="Hospital or blood bank name..."
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Search Radius</label>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    {[5, 10, 25].map((km) => (
                      <button
                        key={km}
                        type="button"
                        onClick={() => {
                          setCenterRadius(km);
                          fetchDbCenters({ radius: km });
                        }}
                        style={{
                          flex: 1,
                          padding: '0.55rem 0.4rem',
                          borderRadius: '8px',
                          border: centerRadius === km ? '1px solid #00d2ff' : '1px solid rgba(255,255,255,0.1)',
                          background: centerRadius === km ? 'rgba(0, 210, 255, 0.16)' : '#0a0c10',
                          color: centerRadius === km ? '#00d2ff' : '#9ca3af',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer'
                        }}
                      >
                        {km} km
                      </button>
                    ))}
                  </div>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Facility Category</label>
                  <select
                    value={centerType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCenterType(val);
                      fetchDbCenters({ type: val });
                    }}
                  >
                    <option value="All">All Facilities</option>
                    <option value="Hospital">Hospitals</option>
                    <option value="BloodBank">Blood Banks</option>
                    <option value="DonationCentre">Donation Centres</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Blood Group Filter</label>
                  <select
                    value={centerBloodGroup}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCenterBloodGroup(val);
                      fetchDbCenters({ bloodGroup: val });
                    }}
                  >
                    <option value="All">All Groups</option>
                    {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fetchDbCenters()}
                  disabled={centerLoading}
                  style={{ height: '42px' }}
                >
                  Apply Filters
                </button>
              </div>

              {centerError && <div className="ll-alert ll-alert-error">⚠️ {centerError}</div>}

              {/* Nearby Centers Grid */}
              {centerLoading && dbCenters.length === 0 ? (
                <div className="ll-panel" style={{ textAlign: 'center', color: '#9ca3af' }}>
                  ⏳ Discovering verified nearby hospitals &amp; blood banks within {centerRadius} km...
                </div>
              ) : dbCenters.length === 0 ? (
                <div style={{ background: '#121620', borderRadius: '12px', padding: '2rem', textAlign: 'center', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <p style={{ color: '#9ca3af', fontSize: '1.05rem', margin: 0 }}>
                    No hospitals or blood banks found within {centerRadius} km matching your filters. Try expanding the radius to 10 km or 25 km.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '1.25rem' }}>
                  {dbCenters.map((bank) => {
                    const bankCoords = bank.location?.coordinates;
                    const destLat = bank.latitude ?? bank.lat ?? (Array.isArray(bankCoords) ? bankCoords[1] : null);
                    const destLon = bank.longitude ?? bank.lon ?? (Array.isArray(bankCoords) ? bankCoords[0] : null);
                    const cleanPhone = bank.phone && !/unavailable|not available/i.test(bank.phone) ? bank.phone : '';
                    const mapsUrl =
                      destLat !== null && destLat !== undefined && destLon !== null && destLon !== undefined
                        ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${gpsLat},${gpsLon}`)}&destination=${encodeURIComponent(`${destLat},${destLon}`)}&travelmode=driving`
                        : `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${gpsLat},${gpsLon}`)}&destination=${encodeURIComponent(`${bank.name || ''} ${bank.address || ''}`)}&travelmode=driving`;

                    return (
                      <div key={bank.id || bank._id || `${bank.name}-${bank.address}`} style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.4rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                          <div>
                            <h3 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold', color: '#fff' }}>{bank.name}</h3>
                            <p style={{ fontSize: '0.84rem', color: '#9ca3af', margin: '0.25rem 0', lineHeight: 1.4 }}>📍 {bank.address || 'Address unavailable'}</p>
                            <span style={{ fontSize: '0.8rem', color: '#00d2ff', fontWeight: 600 }}>
                              {bank.type || 'Hospital'} • {bank.distance !== undefined && bank.distance !== null ? `${bank.distance} km away` : 'Nearby'}
                            </span>
                            {bank.openingHours && (
                              <span style={{ display: 'block', fontSize: '0.78rem', color: '#10b981', marginTop: '0.2rem' }}>
                                🕒 {bank.openingHours}
                              </span>
                            )}
                          </div>
                          <span style={{
                            background: bank.type === 'BloodBank' ? 'rgba(220, 38, 38, 0.16)' : bank.type === 'DonationCentre' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(37, 99, 235, 0.16)',
                            color: bank.type === 'BloodBank' ? '#fca5a5' : bank.type === 'DonationCentre' ? '#6ee7b7' : '#93c5fd',
                            padding: '0.22rem 0.6rem',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: 'bold',
                            whiteSpace: 'nowrap'
                          }}>
                            {bank.type || 'Facility'}
                          </span>
                        </div>

                        <div style={{ fontSize: '0.82rem', color: cleanPhone ? '#d1d5db' : '#6b7280' }}>
                          📞 {cleanPhone ? cleanPhone : 'Phone number not available'}
                        </div>

                        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: 'auto' }}>
                          {cleanPhone ? (
                            <a href={`tel:${cleanPhone}`} style={{ flex: 1, textDecoration: 'none' }}>
                              <button type="button" style={{ width: '100%', background: '#2563eb', color: '#fff', border: 'none', padding: '0.6rem 0.85rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem', cursor: 'pointer' }}>
                                📞 Call
                              </button>
                            </a>
                          ) : (
                            <button type="button" disabled style={{ flex: 1, background: '#1e293b', color: '#6b7280', border: '1px solid rgba(255,255,255,0.06)', padding: '0.6rem 0.85rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem', cursor: 'not-allowed' }}>
                              No Phone
                            </button>
                          )}
                          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" style={{ flex: 1, textDecoration: 'none' }}>
                            <button type="button" style={{ width: '100%', background: '#10b981', color: '#fff', border: 'none', padding: '0.6rem 0.85rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem', cursor: 'pointer' }}>
                              🧭 Get Directions
                            </button>
                          </a>
                          {isDonor && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('donate_blood')}
                              style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.6rem 0.85rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem', cursor: 'pointer' }}
                            >
                              📅 Book
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 10. EDIT PROFILE VIEW */}
          {activeTab === 'edit_profile' && (
            <div style={{ maxWidth: '800px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div>
                <h2 style={{ fontSize: '1.8rem', margin: 0 }}>👤 Profile & Settings</h2>
                <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.95rem' }}>
                  Update your contact details, blood group, availability switch, and live GPS coordinates.
                </p>
              </div>

              {editProfileMsg && (() => {
                const isErr = editProfileMsg.startsWith('Failed') || editProfileMsg.startsWith('Unable');
                return (
                  <div style={{
                    background: isErr ? 'rgba(255, 62, 62, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                    border: `1px solid ${isErr ? 'rgba(255, 62, 62, 0.4)' : 'rgba(16, 185, 129, 0.3)'}`,
                    color: isErr ? '#fca5a5' : '#10b981',
                    padding: '1rem',
                    borderRadius: '10px',
                    fontWeight: 'bold'
                  }}>
                    {isErr ? '⚠️' : '✓'} {editProfileMsg}
                  </div>
                );
              })()}

              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem' }}>
                <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', paddingBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    {profileForm.profilePhoto ? (
                      <img
                        src={profileForm.profilePhoto}
                        alt="Profile"
                        style={{ width: '64px', height: '64px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #ff3e3e' }}
                      />
                    ) : (
                      <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: '#b91c1c', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '1.2rem' }}>
                        {profileForm.bloodGroup || 'O+'}
                      </div>
                    )}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <strong style={{ color: '#fff', fontSize: '1rem', display: 'block' }}>{user?.name}</strong>
                      <span style={{ color: '#9ca3af', fontSize: '0.84rem', display: 'block' }}>
                        📧 {user?.email || 'No email'} • Role: <strong style={{ color: '#00d2ff' }}>{isDonor ? 'Blood Donor' : 'Request Blood User'}</strong>
                      </span>
                      <div style={{ marginTop: '0.45rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <label style={{ background: '#1e293b', color: '#fff', border: '1px solid rgba(255,255,255,0.15)', padding: '0.3rem 0.7rem', borderRadius: '6px', fontSize: '0.78rem', cursor: 'pointer' }}>
                          📷 Upload Profile Photo
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            style={{ display: 'none' }}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              if (file.size > 180000) {
                                setEditProfileMsg('Failed: Profile photo must be under 180 KB.');
                                return;
                              }
                              const reader = new FileReader();
                              reader.onload = () => {
                                if (typeof reader.result === 'string') {
                                  setProfileForm(prev => ({ ...prev, profilePhoto: reader.result }));
                                }
                              };
                              reader.readAsDataURL(file);
                            }}
                          />
                        </label>
                        {profileForm.profilePhoto && (
                          <button
                            type="button"
                            onClick={() => setProfileForm(prev => ({ ...prev, profilePhoto: '' }))}
                            style={{ background: 'transparent', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.35)', padding: '0.28rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', cursor: 'pointer' }}
                          >
                            Remove Photo
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Full Name</label>
                      <input 
                        type="text" 
                        value={profileForm.name} 
                        onChange={e => setProfileForm({ ...profileForm, name: e.target.value })} 
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                        required 
                      />
                    </div>

                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Phone Number</label>
                      <input 
                        type="tel" 
                        value={profileForm.phone} 
                        onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })} 
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                        required 
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Full Address</label>
                    <input 
                      type="text" 
                      value={profileForm.address} 
                      onChange={e => setProfileForm({ ...profileForm, address: e.target.value })} 
                      style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                      required 
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1.25rem' }}>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Blood Group</label>
                      <select 
                        value={profileForm.bloodGroup} 
                        onChange={e => setProfileForm({ ...profileForm, bloodGroup: e.target.value })}
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                      >
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Role (Locked)</label>
                      <select
                        value={(profileForm.role === 'DONOR' || profileForm.role === 'Donor') ? 'DONOR' : 'REQUEST_BLOOD_USER'}
                        disabled
                        title="Account role is set at registration and cannot be changed in Profile."
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#9ca3af', padding: '0.7rem', borderRadius: '8px', width: '100%', cursor: 'not-allowed' }}
                      >
                        <option value="REQUEST_BLOOD_USER">Request Blood User</option>
                        <option value="DONOR">Blood Donor</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Weight (kg)</label>
                      <input 
                        type="number" 
                        value={profileForm.weight} 
                        onChange={e => setProfileForm({ ...profileForm, weight: parseInt(e.target.value) || 60 })} 
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Gender (Indian Cooldown Rule)</label>
                      <select
                        value={profileForm.gender}
                        onChange={e => setProfileForm({ ...profileForm, gender: e.target.value })}
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                      >
                        <option value="">Select Gender</option>
                        <option value="Male">Male (90-Day Interval)</option>
                        <option value="Female">Female (120-Day Interval)</option>
                        <option value="Other">Other (90-Day Interval)</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af', fontSize: '0.85rem', display: 'block', marginBottom: '0.3rem' }}>Age (Years)</label>
                      <input
                        type="number"
                        value={profileForm.age}
                        onChange={e => setProfileForm({ ...profileForm, age: parseInt(e.target.value) || 26 })}
                        style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.7rem', borderRadius: '8px', width: '100%' }}
                      />
                    </div>
                  </div>

                  {/* Availability Toggle for Donors */}
                  {(profileForm.role === 'DONOR' || profileForm.role === 'Donor') ? (
                    <div style={{ background: profileForm.isAvailable ? 'rgba(16, 185, 129, 0.1)' : '#0a0c10', padding: '1.25rem', borderRadius: '12px', border: profileForm.isAvailable ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <strong style={{ color: '#fff', fontSize: '1rem' }}>🩸 Donation Availability (Donor)</strong>
                          <span style={{ background: profileForm.isAvailable ? '#10b981' : '#f59e0b', color: '#fff', fontSize: '0.75rem', fontWeight: 800, padding: '0.15rem 0.55rem', borderRadius: '4px' }}>
                            {profileForm.isAvailable ? 'AVAILABLE & ONLINE' : 'UNAVAILABLE / OFF DUTY'}
                          </span>
                        </div>
                        <p style={{ margin: '0.3rem 0 0 0', fontSize: '0.85rem', color: '#9ca3af', lineHeight: 1.4 }}>
                          When enabled, you receive incoming emergency blood requests and appear in proximity match results for nearby patients.
                        </p>
                      </div>
                      <input 
                        type="checkbox" 
                        checked={profileForm.isAvailable} 
                        onChange={e => setProfileForm({ ...profileForm, isAvailable: e.target.checked })} 
                        style={{ accentColor: '#10b981', width: '24px', height: '24px', cursor: 'pointer' }}
                      />
                    </div>
                  ) : (
                    <div style={{ background: 'rgba(0, 210, 255, 0.08)', border: '1px solid rgba(0, 210, 255, 0.25)', padding: '1rem', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <span style={{ fontSize: '1.4rem' }}>👤</span>
                      <div>
                        <strong style={{ color: '#00d2ff', fontSize: '0.95rem' }}>Account Role: User (Request Blood)</strong>
                        <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.8rem', color: '#9ca3af' }}>
                          For users who need blood and want to submit blood requests. Role is set during registration and cannot be changed here.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Coordinates & GPS */}
                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                      <div>
                        <label style={{ color: '#00d2ff', fontWeight: 'bold', fontSize: '0.9rem', display: 'block' }}>📍 Live GPS & Manual Location Settings</label>
                        <span style={{ fontSize: '0.78rem', color: '#9ca3af' }}>
                          Last Saved Update: {user?.locationUpdatedAt ? new Date(user.locationUpdatedAt).toLocaleString() : 'Not recorded yet'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button 
                          type="button" 
                          onClick={captureAndSaveProfileGps}
                          disabled={isSavingProfileGps}
                          style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.35rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: isSavingProfileGps ? 'wait' : 'pointer' }}
                        >
                          {isSavingProfileGps ? 'Locating GPS...' : '📍 Share Live GPS Location'}
                        </button>
                        <button 
                          type="button" 
                          onClick={() => setShowManualProfileMap(prev => !prev)} 
                          style={{ background: '#1e293b', color: '#fff', border: '1px solid rgba(255,255,255,0.15)', padding: '0.35rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          {showManualProfileMap ? 'Hide Map Picker' : '🗺️ Select Manually on Map'}
                        </button>
                      </div>
                    </div>

                    {profileGpsStatus && (
                      <div style={{ background: 'rgba(0, 210, 255, 0.08)', border: '1px solid rgba(0, 210, 255, 0.25)', color: '#cbd5e1', padding: '0.6rem 0.85rem', borderRadius: '8px', fontSize: '0.82rem' }}>
                        {profileGpsStatus}
                      </div>
                    )}

                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', background: '#0a0c10', border: '1px solid rgba(255,255,255,0.08)', padding: '0.75rem 1rem', borderRadius: '10px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(profileForm.locationConsent)}
                        onChange={e => setProfileForm({ ...profileForm, locationConsent: e.target.checked })}
                        style={{ accentColor: '#10b981', width: '18px', height: '18px', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '0.84rem', color: '#d1d5db', lineHeight: 1.4 }}>
                        I consent to share my live GPS pin on the coordination map with compatible requesters. (When disabled, only approximate distance km is used without exposing exact coordinates.)
                      </span>
                    </label>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ color: '#9ca3af', fontSize: '0.75rem' }}>Latitude</label>
                        <input 
                          type="text" 
                          value={profileForm.lat} 
                          onChange={e => setProfileForm({ ...profileForm, lat: e.target.value })}
                          style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem', borderRadius: '6px', width: '100%', marginTop: '0.2rem' }}
                        />
                      </div>
                      <div>
                        <label style={{ color: '#9ca3af', fontSize: '0.75rem' }}>Longitude</label>
                        <input 
                          type="text" 
                          value={profileForm.lon} 
                          onChange={e => setProfileForm({ ...profileForm, lon: e.target.value })}
                          style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem', borderRadius: '6px', width: '100%', marginTop: '0.2rem' }}
                        />
                      </div>
                    </div>

                    {showManualProfileMap && (
                      <div>
                        <p style={{ margin: '0 0 0.45rem 0', fontSize: '0.8rem', color: '#9ca3af' }}>
                          Click anywhere on the map below to set your coordinates manually if browser GPS is unavailable:
                        </p>
                        <div id="profile-location-map" style={{ height: '240px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.1)', overflow: 'hidden' }}></div>
                      </div>
                    )}
                  </div>

                  <button type="submit" className="btn-primary" style={{ marginTop: '1rem', padding: '0.85rem', width: '100%', fontSize: '1rem' }}>
                    Save Profile Changes
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* 9. BLOOD STOCK VIEW */}
          {isHospital && activeTab === 'blood_stock' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              <div>
                <div className="panel-header" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ fontSize: '1.5rem', color: '#fff', margin: 0 }}>Blood Stock Matrix</h3>
                  <button className="btn-secondary" onClick={fetchInventory} style={{ padding: '0.4rem 1rem', fontSize: '0.85rem' }}>Sync Stocks</button>
                </div>
                <div className="inventory-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1.2rem' }}>
                  {Object.keys(inventory).map(group => (
                    <div key={group} className="inventory-card" style={{ padding: '1.5rem', background: '#121620', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)', textAlign: 'center' }}>
                      <div className="blood-type" style={{ fontSize: '2rem', fontWeight: 800, color: '#ff3e3e' }}>{group}</div>
                      <div className="units" style={{ fontSize: '1rem', color: '#9ca3af', margin: '0.5rem 0' }}>{inventory[group]} units</div>
                      {isHospital ? (
                        <input 
                          type="number" 
                          defaultValue={inventory[group]} 
                          style={{ marginTop: '0.5rem', width: '80px', padding: '0.3rem', background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', textAlign: 'center', borderRadius: '6px' }}
                          onBlur={(e) => handleUpdateStock(group, e.target.value)}
                        />
                      ) : (
                        <span style={{ fontSize: '0.72rem', color: '#6b7280' }}>Hospital staff editable</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1.5rem' }}>
                <h3 style={{ marginBottom: '1rem', fontSize: '1.4rem', color: '#fff' }}>📍 Proximity Coordinate Grid</h3>
                <div id="map" style={{ height: '260px', borderRadius: '12px' }}></div>
              </div>
            </div>
          )}

          {/* 10. SHORTAGE MAP VIEW */}
          {isHospital && activeTab === 'shortage_map' && (
            <div>
              <h2 style={{ fontSize: '1.8rem', marginBottom: '1.5rem' }}>🤖 AI Blood Shortage Forecast</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1.5rem' }}>
                {Object.keys(predictions).length === 0 ? (
                  <p style={{ color: '#9ca3af' }}>Loading AI shortage predictor data...</p>
                ) : (
                  Object.keys(predictions).map(group => {
                    const pred = predictions[group];
                    return (
                      <div key={group} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1.25rem', background: '#121620', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)' }}>
                        <span style={{ fontWeight: 700, fontSize: '1.2rem' }}>{group}</span>
                        <span style={{ color: '#9ca3af', fontSize: '0.95rem' }}>Forecast Shortage Risk: {pred.riskScore}%</span>
                        <span className={`risk-indicator risk-${pred.alertLevel.toLowerCase()}`} style={{ fontSize: '0.8rem', padding: '0.25rem 0.6rem' }}>
                          {pred.alertLevel}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* 11. AI HEALTH ASSISTANT VIEW */}
          {activeTab === 'ai_assistant' && (
            <AiHealthAssistantView
              API_BASE={API_BASE}
              token={token}
              onUnauthorized={handleLogout}
            />
          )}

          {/* 12. HOSPITAL PORTAL VIEW */}
          {isHospital && (activeTab === 'hospital_portal' || activeTab === 'hospitals') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              
              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem' }}>
                <h3 style={{ fontSize: '1.4rem', color: '#fff', marginBottom: '1.25rem' }}>🚨 Quick SOS Dispatch & AI Emergency Priority Matching</h3>
                <form onSubmit={handleTriggerSOS} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                  <div className="form-group">
                    <label style={{ color: '#9ca3af' }}>Patient Full Name</label>
                    <input type="text" value={reqPatient} onChange={e => setReqPatient(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem 1rem', borderRadius: '6px', width: '100%', marginTop: '0.3rem' }} required />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af' }}>Blood Group</label>
                      <select value={reqBloodGroup} onChange={e => setReqBloodGroup(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem', borderRadius: '6px', width: '100%', marginTop: '0.3rem' }}>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af' }}>Units</label>
                      <input type="number" min="1" max="10" value={reqUnits} onChange={e => setReqUnits(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem', borderRadius: '6px', width: '100%', marginTop: '0.3rem' }} required />
                    </div>
                    <div className="form-group">
                      <label style={{ color: '#9ca3af' }}>Urgency</label>
                      <select value={reqUrgency} onChange={e => setReqUrgency(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem', borderRadius: '6px', width: '100%', marginTop: '0.3rem' }}>
                        <option value="Normal">Normal</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>
                  </div>
                  <div className="form-group">
                    <label style={{ color: '#9ca3af' }}>Contact Phone</label>
                    <input type="tel" value={reqPhone} onChange={e => setReqPhone(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.6rem 1rem', borderRadius: '6px', width: '100%', marginTop: '0.3rem' }} required />
                  </div>
                  <button type="submit" className="btn-primary" style={{ width: '100%', padding: '0.8rem' }}>Broadcast SOS Alert</button>
                </form>

                {matchedDonors.length > 0 && (
                  <div style={{ marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1.25rem' }}>
                    <h4 style={{ margin: '0 0 0.85rem 0', color: '#00d2ff', fontSize: '1.05rem' }}>
                      🤖 AI Matched Eligible & Available Donors ({matchedDonors.length})
                    </h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.9rem' }}>
                      {matchedDonors.map((m, idx) => (
                        <div key={m.donor?.id || idx} style={{ background: '#0a0c10', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '10px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ color: '#fff' }}>{m.donor?.name} ({m.donor?.bloodGroup})</strong>
                            <span style={{ background: 'rgba(16, 185, 129, 0.2)', color: '#10b981', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 'bold' }}>
                              AI {m.aiScore}%
                            </span>
                          </div>
                          <span style={{ fontSize: '0.78rem', color: '#9ca3af' }}>
                            {m.priorityTier || 'Matched'} • {m.distance} km • ETA {m.etaMinutes || 8} mins {m.isVerifiedDonor ? '• 🛡️ Verified' : ''}
                          </span>
                          <button
                            onClick={() => {
                              setSelectedDonorForRequest({ ...m.donor, _id: m.donor.id });
                              setDirectReqPhone(user?.phone || reqPhone || '');
                              setSendRequestModalOpen(true);
                            }}
                            style={{ marginTop: '0.4rem', background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.45rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            Send Direct Request
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Authorized Hospital Staff: Confirm Successful Donations */}
              {isHospital && (
                <div style={{ background: '#121620', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '16px', padding: '2rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div>
                      <h3 style={{ fontSize: '1.3rem', color: '#10b981', margin: 0 }}>✅ Hospital Donation Confirmation Queue</h3>
                      <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: '#9ca3af' }}>
                        Confirm successful blood donations to record MongoDB history, calculate 90/120-day next eligibility, update blood stock, and issue digital certificates.
                      </p>
                    </div>
                    <button className="btn-secondary" onClick={fetchHospitalQueue} style={{ padding: '0.4rem 0.9rem', fontSize: '0.8rem' }}>🔄 Refresh Queue</button>
                  </div>

                  {hospitalQueue.confirmableRequests.length === 0 ? (
                    <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: 0 }}>No accepted blood requests awaiting hospital confirmation right now.</p>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Patient</th>
                          <th>Donor</th>
                          <th>Blood Group</th>
                          <th>Donation Type</th>
                          <th style={{ textAlign: 'right' }}>Confirm</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hospitalQueue.confirmableRequests.map((req) => {
                          const donorObj = req.acceptedDonors?.[0]?.donor || req.targetDonor;
                          return (
                            <tr key={req._id}>
                              <td><strong>{req.patientName}</strong> ({req.unitsRequired} U)</td>
                              <td>{donorObj?.name || 'Assigned Donor'}</td>
                              <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{req.bloodGroup}</td>
                              <td>
                                <select
                                  value={confirmDonationTypes[req._id] || 'Whole Blood'}
                                  onChange={e => setConfirmDonationTypes(prev => ({ ...prev, [req._id]: e.target.value }))}
                                  style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.35rem 0.5rem', borderRadius: '6px', fontSize: '0.8rem' }}
                                >
                                  <option value="Whole Blood">Whole Blood</option>
                                  <option value="Platelets">Platelets</option>
                                  <option value="Plasma">Plasma</option>
                                  <option value="Double Red Cells">Double Red Cells</option>
                                </select>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  onClick={() => handleConfirmDonation(req._id)}
                                  style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                  ✓ Confirm Donation
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* Authorized Hospital Staff: Donor Verification Queue */}
              {isHospital && (
                <div style={{ background: '#121620', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '16px', padding: '2rem' }}>
                  <h3 style={{ fontSize: '1.3rem', color: '#00d2ff', margin: '0 0 1rem 0' }}>🛡️ Donor Verification & Medical Approval</h3>
                  {hospitalQueue.donors.length === 0 ? (
                    <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: 0 }}>No registered donors found.</p>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Donor Name</th>
                          <th>Group / Gender</th>
                          <th>Status</th>
                          <th>Medical Approval</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hospitalQueue.donors.map((d) => (
                          <tr key={d._id}>
                            <td><strong>{d.name}</strong></td>
                            <td>{d.bloodGroup} • {d.gender || 'Unspecified'}</td>
                            <td>
                              <span style={{ color: d.isVerifiedDonor ? '#10b981' : '#facc15', fontWeight: 'bold', fontSize: '0.8rem' }}>
                                {d.verificationStatus || (d.isVerifiedDonor ? 'Verified' : 'Unverified')}
                              </span>
                            </td>
                            <td>{d.medicalApproval !== false ? '✅ Approved' : '⚠️ Deferred'}</td>
                            <td style={{ textAlign: 'right', display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                              <button
                                onClick={() => handleVerifyDonor(d._id, 'Verified', true)}
                                style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.35rem 0.75rem', borderRadius: '4px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                              >
                                Verify
                              </button>
                              <button
                                onClick={() => handleVerifyDonor(d._id, 'Rejected', false)}
                                style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.35rem 0.75rem', borderRadius: '4px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                              >
                                Defer
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {recentRequests.length > 0 && (
                <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem' }}>
                  <h3 style={{ fontSize: '1.3rem', color: '#fff', marginBottom: '1rem' }}>📋 Active SOS Board</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Patient Name</th>
                        <th>Group</th>
                        <th>Units</th>
                        <th>Urgency</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentRequests.map(req => (
                        <tr key={req._id}>
                          <td><strong>{req.patientName}</strong></td>
                          <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{req.bloodGroup}</td>
                          <td>{req.unitsRequired}</td>
                          <td><span className={`urgency-${req.urgency.toLowerCase()}`}>{req.urgency}</span></td>
                          <td><span className={`status-tag status-${req.status.toLowerCase()}`}>{req.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Scheduled Donor Appointments Tracking Board for Hospitals/Admins */}
              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem' }}>
                <h3 style={{ fontSize: '1.3rem', color: '#fff', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>📅</span> Scheduled Donor Appointments at Your Center
                </h3>
                {appointments.length === 0 ? (
                  <p style={{ color: '#9ca3af', fontSize: '0.95rem', margin: 0 }}>No scheduled appointments today.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Donor Name</th>
                        <th>Blood Group</th>
                        <th>Scheduled Date</th>
                        <th>Contact Phone</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {appointments.map((apt) => (
                        <tr key={apt._id}>
                          <td><strong>{apt.donor?.name || 'Savior Donor'}</strong></td>
                          <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{apt.bloodGroup || apt.donor?.bloodGroup}</td>
                          <td>{new Date(apt.donationDate).toLocaleDateString()} at {new Date(apt.donationDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                          <td>{apt.donor?.phone || '+91 99000 88888'}</td>
                          <td style={{ textAlign: 'right', display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                            {isHospital ? (
                              <>
                                <button 
                                  onClick={() => handleUpdateAppointmentStatus(apt._id, 'Completed')}
                                  style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.4rem 0.8rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                  Complete
                                </button>
                                <button 
                                  onClick={() => handleUpdateAppointmentStatus(apt._id, 'NoShow')}
                                  style={{ background: '#f59e0b', color: '#fff', border: 'none', padding: '0.4rem 0.8rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                  No Show
                                </button>
                                <button 
                                  onClick={() => handleUpdateAppointmentStatus(apt._id, 'Cancelled')}
                                  style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.4rem 0.8rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <span style={{ color: '#9ca3af', fontSize: '0.8rem' }}>{apt.status} (Hospital confirmation required)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

            </div>
          )}

          {/* 13. ANALYTICS & CERTIFICATES VIEW */}
          {activeTab === 'analytics_certificates' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                <div>
                  <h4 style={{ marginBottom: '0.5rem', color: '#fff' }}>Supply vs Demand Forecasts (Live MongoDB)</h4>
                  <div className="chart-card">
                    {(() => {
                      const pts = supplyDemandMonths.length > 0
                        ? supplyDemandMonths
                        : [
                            { label: 'M-5', demand: 0, supply: 0 },
                            { label: 'M-4', demand: 0, supply: 0 },
                            { label: 'M-3', demand: 0, supply: 0 },
                            { label: 'M-2', demand: 0, supply: 0 },
                            { label: 'M-1', demand: 0, supply: 0 },
                            { label: 'Now', demand: 0, supply: 0 }
                          ];
                      const maxVal = Math.max(10, ...pts.map(p => Math.max(p.demand, p.supply)));
                      const xCoords = [40, 120, 200, 280, 360, 440];
                      const demandPoints = pts.map((p, i) => `${xCoords[i] || 40 + i * 80},${180 - Math.round((p.demand / maxVal) * 150)}`).join(' ');
                      const supplyPoints = pts.map((p, i) => `${xCoords[i] || 40 + i * 80},${180 - Math.round((p.supply / maxVal) * 150)}`).join(' ');
                      return (
                        <svg viewBox="0 0 500 200" className="chart-svg">
                          <line x1="40" y1="20" x2="480" y2="20" stroke="rgba(255,255,255,0.05)" />
                          <line x1="40" y1="80" x2="480" y2="80" stroke="rgba(255,255,255,0.05)" />
                          <line x1="40" y1="140" x2="480" y2="140" stroke="rgba(255,255,255,0.05)" />
                          <line x1="40" y1="180" x2="480" y2="180" stroke="rgba(255,255,255,0.2)" />
                          <polyline fill="none" stroke="#ff3e3e" strokeWidth="3" points={demandPoints} style={{ filter: 'drop-shadow(0px 0px 5px rgba(255,62,62,0.5))' }} />
                          <polyline fill="none" stroke="#00d2ff" strokeWidth="3" points={supplyPoints} style={{ filter: 'drop-shadow(0px 0px 5px rgba(0,210,255,0.5))' }} />
                          <text x="35" y="185" fill="#9ca3af" fontSize="8" textAnchor="end">0</text>
                          <text x="35" y="105" fill="#9ca3af" fontSize="8" textAnchor="end">{Math.round(maxVal / 2)}</text>
                          <text x="35" y="25" fill="#9ca3af" fontSize="8" textAnchor="end">{maxVal}</text>
                          {pts.map((p, i) => (
                            <text key={p.label + i} x={xCoords[i] || 40 + i * 80} y="195" fill="#9ca3af" fontSize="8" textAnchor="middle">{p.label}</text>
                          ))}
                        </svg>
                      );
                    })()}
                    <div style={{ display: 'flex', gap: '1.5rem', justifyContent: 'center', marginTop: '1rem', fontSize: '0.85rem' }}>
                      <span style={{ color: '#ff3e3e' }}>● Patient Demand</span>
                      <span style={{ color: '#00d2ff' }}>● Donor Supply</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h4 style={{ marginBottom: '0.5rem', color: '#fff' }}>Stock Volume Distribution</h4>
                  <div className="chart-card">
                     <svg viewBox="0 0 500 200" className="chart-svg">
                       {Object.keys(inventory).map((group, index) => {
                         const val = inventory[group];
                         const barHeight = Math.max(10, val * 10);
                         const x = 55 + index * 52;
                         const y = 180 - barHeight;
                         return (
                           <g key={group}>
                             <rect x={x} y={y} width="24" height={barHeight} fill="url(#barGradient)" rx="4" style={{ filter: 'drop-shadow(0px 0px 4px rgba(0,210,255,0.2))' }} />
                             <text x={x + 12} y={y - 8} fill="#fff" fontSize="8" textAnchor="middle" fontWeight="bold">{val}</text>
                             <text x={x + 12} y="195" fill="#9ca3af" fontSize="8" textAnchor="middle">{group}</text>
                           </g>
                         );
                       })}
                       <defs>
                         <linearGradient id="barGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                           <stop offset="0%" stopColor="#00d2ff" />
                           <stop offset="100%" stopColor="#005f73" stopOpacity="0.2" />
                         </linearGradient>
                       </defs>
                       <line x1="30" y1="180" x2="480" y2="180" stroke="rgba(255,255,255,0.2)" />
                     </svg>
                   </div>
                </div>
              </div>

              {/* Digital Certificate Section */}
              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem', borderRadius: '16px' }}>
                <h3 style={{ fontSize: '1.4rem', color: '#fff', marginBottom: '1.25rem' }}>📜 Savior Virtual Wallet & QR Certificate</h3>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '2rem', alignItems: 'center' }}>
                  
                  {/* Savior Flip Wallet Card */}
                  <div className={`flip-container ${isWalletFlipped ? 'flipped' : ''}`} onClick={() => setIsWalletFlipped(!isWalletFlipped)} style={{ height: '360px', width: '100%', maxWidth: '300px' }}>
                     <div className="flip-inner">
                       <div className="flip-front" style={{ padding: '1.5rem' }}>
                         <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                           <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#9ca3af' }}>SAVIOR CARD</span>
                           <span style={{ color: '#ff3e3e', fontWeight: 800 }}>{user?.bloodGroup || 'O+'}</span>
                         </div>
                         <div style={{ margin: '1rem 0', textAlign: 'center' }}>
                           <div style={{ fontSize: '2.5rem' }}>❤️</div>
                           <h3 style={{ fontSize: '1.25rem', marginTop: '0.25rem', color: '#fff' }}>{user?.name || 'Savior'}</h3>
                           <p style={{ color: '#00d2ff', fontSize: '0.8rem', fontWeight: 600 }}>Gold Savior</p>
                         </div>
                         <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.5rem' }}>
                           <div>
                             <span style={{ display: 'block', fontSize: '0.65rem', color: '#9ca3af' }}>POINTS</span>
                             <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                               <strong style={{ fontSize: '1.25rem', color: '#00d2ff' }}>{points}</strong>
                               <button 
                                 className="btn-secondary" 
                                 style={{ padding: '0.1rem 0.35rem', fontSize: '0.65rem', minWidth: 'auto', background: 'rgba(0, 210, 255, 0.12)', border: '1px solid rgba(0, 210, 255, 0.25)', height: 'auto', cursor: 'pointer' }}
                                 onClick={(e) => {
                                   e.stopPropagation();
                                   handleAddDemoPoints();
                                 }}
                               >
                                 +100
                               </button>
                             </div>
                           </div>
                           <div>
                             <span style={{ display: 'block', fontSize: '0.65rem', color: '#9ca3af' }}>SAVED</span>
                             <strong style={{ fontSize: '1.25rem', color: '#10b981' }}>{completedCount}</strong>
                           </div>
                         </div>
                         <div className="wallet-badge-grid" style={{ marginTop: '0.5rem' }}>
                           {badges.includes('First Savior') && <span className="wallet-badge-item">🏅</span>}
                           {badges.includes('Bronze Life Saver') && <span className="wallet-badge-item">🥈</span>}
                           {badges.includes('Silver Life Saver') && <span className="wallet-badge-item">🥇</span>}
                         </div>
                         <p style={{ textAlign: 'center', fontSize: '0.7rem', color: '#9ca3af', marginTop: '0.5rem' }}>Tap card to flip to QR ID</p>
                       </div>
                       
                       <div className="flip-back">
                         <h4 style={{ marginBottom: '0.5rem', color: '#fff', fontSize: '1rem' }}>Digital Donor QR ID</h4>
                         <div style={{ background: '#fff', padding: '0.5rem', borderRadius: '8px' }}>
                           <svg width="110" height="110" viewBox="0 0 29 29">
                             <path d="M0 0h7v7H0zm1 1v5h5V1zm22-1h7v7h-7zm1 1v5h5V1zM0 22h7v7H0zm1 1v5h5v-5zm15-18h2v2h-2zm4-4h2v2h-2zm-2 2h2v2h-2zm6 2h2v2h-2zm-6 4h2v2h-2zm4 0h2v2h-2zm2-2h2v2h-2zm2 2h2v2h-2zm-12 8h2v2h-2zm2-2h2v2h-2zm-2 4h2v2h-2zm4-2h2v2h-2zm4-2h2v2h-2zm-2 2h2v2h-2zm6 0h2v2h-2zm-4 4h2v2h-2zm4 0h2v2h-2zm-8 2h2v2h-2zm2-2h2v2h-2zm-2 4h2v2h-2zm4-2h2v2h-2z" fill="#000"/>
                           </svg>
                         </div>
                         <p style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#9ca3af' }}>Scan at the donation center.</p>
                         <button className="btn-secondary" style={{ marginTop: '0.75rem', padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}>Flip Card</button>
                       </div>
                     </div>
                  </div>

                  {/* Vouchers and Honor board */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div style={{ padding: '1rem', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '8px', background: 'rgba(0,0,0,0.15)' }}>
                        <strong>🎁 Full Wellness Checkup</strong>
                        <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: '0.25rem 0' }}>Comprehensive clinical package</p>
                        <button className="btn-primary" onClick={() => handleRedeemVoucher('Free Health Checkup', 200)} style={{ fontSize: '0.8rem', padding: '0.3rem 0.75rem', marginTop: '0.5rem' }}>Redeem 200 pts</button>
                      </div>
                      <div style={{ padding: '1rem', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '8px', background: 'rgba(0,0,0,0.15)' }}>
                        <strong>☕ Breakfast Coffee</strong>
                        <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: '0.25rem 0' }}>Complimentary drink at bakeries</p>
                        <button className="btn-primary" onClick={() => handleRedeemVoucher('Free Coffee Reward', 80)} style={{ fontSize: '0.8rem', padding: '0.3rem 0.75rem', marginTop: '0.5rem' }}>Redeem 80 pts</button>
                      </div>
                    </div>
                    
                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1rem' }}>
                      <h4 style={{ marginBottom: '0.5rem', color: '#fff', fontSize: '1.1rem' }}>Savings Honor Board</h4>
                      {leaderboard.map((ld, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.9rem' }}>
                          <span>{i + 1}. <strong>{ld.name}</strong> ({ld.bloodGroup})</span>
                          <span style={{ color: '#00d2ff', fontWeight: 600 }}>{ld.rewardsPoints} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              </div>

              {/* Donor Achievements Section */}
              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem', borderRadius: '16px' }}>
                <h3 style={{ fontSize: '1.4rem', color: '#fff', marginBottom: '1rem' }}>🏆 Donor Achievements</h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1rem' }}>
                  {(achievements.length > 0 ? achievements : [
                    { id: 'first', title: 'First Savior', description: 'Complete 1 verified donation', icon: '🏅', unlocked: completedCount >= 1, progress: Math.min(completedCount, 1), target: 1 },
                    { id: 'bronze', title: 'Bronze Life Saver', description: 'Complete 3 verified donations', icon: '🥉', unlocked: completedCount >= 3, progress: Math.min(completedCount, 3), target: 3 },
                    { id: 'silver', title: 'Silver Life Saver', description: 'Complete 5 verified donations', icon: '🥈', unlocked: completedCount >= 5, progress: Math.min(completedCount, 5), target: 5 },
                    { id: 'hero', title: 'Hero Donor', description: 'Complete 10 verified donations', icon: '🥇', unlocked: completedCount >= 10, progress: Math.min(completedCount, 10), target: 10 }
                  ]).map(ach => (
                    <div key={ach.id} style={{
                      background: '#0a0c10',
                      border: ach.unlocked ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(255,255,255,0.06)',
                      borderRadius: '12px',
                      padding: '1rem',
                      opacity: ach.unlocked ? 1 : 0.7
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '1.5rem' }}>{ach.icon}</span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 'bold', color: ach.unlocked ? '#10b981' : '#9ca3af' }}>
                          {ach.unlocked ? 'UNLOCKED' : `${ach.progress}/${ach.target}`}
                        </span>
                      </div>
                      <h4 style={{ margin: '0.5rem 0 0.2rem 0', color: '#fff', fontSize: '1rem' }}>{ach.title}</h4>
                      <p style={{ margin: 0, fontSize: '0.78rem', color: '#9ca3af' }}>{ach.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Digital Donation Certificates & History */}
              <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '2rem', borderRadius: '16px' }}>
                <h3 style={{ fontSize: '1.4rem', color: '#fff', marginBottom: '1rem' }}>📜 Digital Donation Certificates ({certificates.length})</h3>
                {certificates.length === 0 ? (
                  <p style={{ color: '#9ca3af', fontSize: '0.9rem' }}>Digital certificates will appear here automatically once a patient confirms your completed blood donation.</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1rem' }}>
                    {certificates.map(cert => (
                      <div key={cert.id} style={{ background: '#0a0c10', border: '1px solid rgba(0, 210, 255, 0.3)', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: '#00d2ff', fontWeight: 'bold', fontSize: '0.8rem' }}>{cert.certificateId}</span>
                          <span style={{ background: '#b91c1c', color: '#fff', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>{cert.bloodGroup}</span>
                        </div>
                        <strong style={{ color: '#fff', fontSize: '1.05rem' }}>{cert.hospitalName}</strong>
                        <span style={{ color: '#9ca3af', fontSize: '0.82rem' }}>{cert.donationType} • {cert.units} unit(s) • {new Date(cert.donationDate).toLocaleDateString()}</span>
                        <button
                          onClick={() => setSelectedCertificate(cert)}
                          style={{ marginTop: '0.4rem', background: '#2563eb', color: '#fff', border: 'none', padding: '0.5rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          View Digital Certificate
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <h4 style={{ fontSize: '1.15rem', color: '#fff', margin: '1.75rem 0 0.75rem 0' }}>Donation History ({donationHistory.length})</h4>
                {donationHistory.length === 0 ? (
                  <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: 0 }}>No donations recorded yet.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Hospital</th>
                        <th>Blood Group</th>
                        <th>Type</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {donationHistory.map(don => (
                        <tr key={don._id}>
                          <td>{new Date(don.donationDate).toLocaleDateString()}</td>
                          <td>{don.hospitalName || don.hospital?.name || 'Authorized Hospital'}</td>
                          <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{don.bloodGroup}</td>
                          <td>{don.donationType || 'Whole Blood'}</td>
                          <td>{don.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

            </div>
          )}

          {/* Medical Report Analysis view */}
          {activeTab === 'report' && (
            <MedicalReportScannerView
              apiBase={API_BASE}
              token={token}
              onUnauthorized={handleLogout}
              savedResult={reportResult}
              onResultSaved={setReportResult}
            />
          )}

        </main>
      </div>

      {/* 💬 Direct Text Messaging Modal with Donors */}
      {activeDonorForMsg && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '1rem'
        }}>
          <div style={{
            background: '#121620',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '600px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 50px rgba(0,0,0,0.8)',
            overflow: 'hidden'
          }}>
            {/* Header */}
            <div style={{
              background: 'linear-gradient(135deg, #1e293b, #0f172a)',
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              justify: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{
                  background: '#ef4444',
                  color: '#fff',
                  width: '46px',
                  height: '46px',
                  borderRadius: '50%',
                  display: 'flex',
                  justify: 'center',
                  alignItems: 'center',
                  fontWeight: 800,
                  fontSize: '1.1rem',
                  boxShadow: '0 0 12px rgba(239, 68, 68, 0.4)'
                }}>
                  {activeDonorForMsg.bloodGroup || 'O+'}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#fff', fontWeight: 'bold' }}>
                    💬 Chat with {activeDonorForMsg.name}
                  </h3>
                  <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#9ca3af' }}>
                    {isDonor && activeDonorForMsg.role !== 'Donor'
                      ? <>Requester Coordination • Blood Group Needed: <strong style={{ color: '#ff3e3e' }}>{activeDonorForMsg.bloodGroup || 'O+'}</strong></>
                      : <>Blood Group: <strong style={{ color: '#ff3e3e' }}>{activeDonorForMsg.bloodGroup || 'O+'}</strong> ({getBloodCompatibility(activeDonorForMsg.bloodGroup || 'O+').donate})</>}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setActiveDonorForMsg(null)}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.5rem', cursor: 'pointer', padding: '0.2rem 0.5rem' }}
              >
                ✕
              </button>
            </div>

            {/* Quick Text Templates */}
            <div style={{ padding: '0.75rem 1.25rem', background: '#0a0c10', borderBottom: '1px solid rgba(255,255,255,0.05)', display: 'flex', gap: '0.5rem', overflowX: 'auto' }}>
              <span style={{ fontSize: '0.75rem', color: '#9ca3af', alignSelf: 'center', whiteSpace: 'nowrap' }}>Quick SMS:</span>
              {isDonor && activeDonorForMsg.role !== 'Donor' ? (
                <>
                  <button
                    onClick={() => handleSendDonorMessage(`🚗 On my way to the hospital now for your ${activeDonorForMsg.bloodGroup || 'O+'} blood request.`)}
                    style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    🚗 On My Way
                  </button>
                  <button
                    onClick={() => handleSendDonorMessage(`🏥 Reached the hospital blood bank desk. Ready for screening.`)}
                    style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    🏥 Reached Hospital
                  </button>
                  <button
                    onClick={() => handleSendDonorMessage(`⏱️ Estimated arrival time is ~20 minutes. Please keep hospital contact handy.`)}
                    style={{ background: 'rgba(234, 179, 8, 0.15)', color: '#facc15', border: '1px solid rgba(234, 179, 8, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    ⏱️ Share ETA
                  </button>
                </>
              ) : (
                <>
                  <button 
                    onClick={() => handleSendDonorMessage(`🚨 URGENT: Need ${activeDonorForMsg.bloodGroup || 'O+'} blood for emergency patient. Are you available?`)}
                    style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    🚨 Urgent Request
                  </button>
                  <button 
                    onClick={() => handleSendDonorMessage(`📍 Location: Hospital Emergency Trauma Center, Jubilee Hills. Route directions sent.`)}
                    style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    📍 Share Location
                  </button>
                  <button 
                    onClick={() => handleSendDonorMessage(`⏱️ Could you please share your estimated arrival time (ETA)?`)}
                    style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', whiteSpace: 'nowrap', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    ⏱️ Ask ETA
                  </button>
                </>
              )}
            </div>

            {/* Messages Stream */}
            <div style={{ flex: 1, padding: '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.8rem', background: '#0d1117' }}>
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px dashed rgba(255,255,255,0.1)', padding: '0.75rem', borderRadius: '8px', textAlign: 'center', fontSize: '0.8rem', color: '#9ca3af', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <span>🔒 Private channel with {isDonor && activeDonorForMsg.role !== 'Donor' ? 'requester' : 'donor'} <strong>{activeDonorForMsg.name}</strong></span>
                <span style={{ color: isOnline ? '#10b981' : '#f59e0b', fontWeight: 700, fontSize: '0.74rem' }}>
                  {isOnline ? '● Real-Time Connected' : '● Reconnecting...'}
                </span>
              </div>

              {chatError && (
                <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', padding: '0.75rem 1rem', borderRadius: '8px', fontSize: '0.84rem' }}>
                  ⚠️ {chatError}
                </div>
              )}

              {((donorChatLogs[activeDonorForMsg._id || activeDonorForMsg.id] || [])).length === 0 ? (
                <div style={{ textAlign: 'center', color: '#9ca3af', padding: '1.5rem 0.5rem', fontSize: '0.86rem' }}>
                  No persisted messages yet. Start coordinating your blood donation here.
                </div>
              ) : (
                (donorChatLogs[activeDonorForMsg._id || activeDonorForMsg.id] || []).map((msg, i) => (
                  <div 
                    key={msg._id || i} 
                    style={{ 
                      alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '80%',
                      background: msg.sender === 'user' ? '#2563eb' : '#1e293b',
                      color: '#fff',
                      padding: '0.75rem 1rem',
                      borderRadius: msg.sender === 'user' ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                      fontSize: '0.9rem',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
                    }}
                  >
                    <div style={{ fontSize: '0.7rem', opacity: 0.78, marginBottom: '2px', fontWeight: 700 }}>
                      {msg.senderName || (msg.sender === 'user' ? (user?.name || 'You') : activeDonorForMsg.name)}
                    </div>
                    <div>{msg.text}</div>
                    <div style={{ fontSize: '0.65rem', opacity: 0.7, marginTop: '4px', textAlign: 'right' }}>
                      {msg.timestamp}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Input Footer & Cellular SMS launcher */}
            <div style={{ padding: '1.25rem', background: '#121620', borderTop: '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <form 
                onSubmit={(e) => { e.preventDefault(); handleSendDonorMessage(); }} 
                style={{ display: 'flex', gap: '0.5rem' }}
              >
                <input 
                  type="text" 
                  value={donorMsgInput} 
                  onChange={e => setDonorMsgInput(e.target.value)} 
                  placeholder={`Type message to ${activeDonorForMsg.name} (${activeDonorForMsg.bloodGroup})...`}
                  style={{ flex: 1, background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '10px', fontSize: '0.9rem' }}
                />
                <button 
                  type="submit" 
                  style={{ background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.75rem 1.25rem', borderRadius: '10px', fontWeight: 'bold', cursor: 'pointer' }}
                >
                  Send Text
                </button>
              </form>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <a 
                  href={`sms:${activeDonorForMsg.phone || '+919876543210'}?body=Hello%20${encodeURIComponent(activeDonorForMsg.name)},%20emergency%20blood%20request%20for%20${activeDonorForMsg.bloodGroup}%20group.`}
                  style={{ textDecoration: 'none', color: '#00d2ff', fontSize: '0.8rem', fontWeight: 'bold' }}
                >
                  📲 Launch Cellular SMS App ({activeDonorForMsg.phone || '+91 98765 43210'})
                </a>
                <button 
                  onClick={() => {
                    setActiveDonorForRoute(activeDonorForMsg);
                    setActiveDonorForMsg(null);
                  }}
                  style={{ background: 'transparent', border: '1px solid rgba(0, 210, 255, 0.4)', color: '#00d2ff', padding: '0.3rem 0.7rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                >
                  🗺️ Switch to Live Route Map
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 🗺️ Live Location Route Navigation Map Modal */}
      {activeDonorForRoute && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '1rem'
        }}>
          <div style={{
            background: '#121620',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '920px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 60px rgba(0,0,0,0.9)',
            overflow: 'hidden'
          }}>
            {/* Route Header */}
            <div style={{
              background: 'linear-gradient(135deg, #0f172a, #1e293b)',
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              justify: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{ background: '#00d2ff', color: '#000', padding: '0.6rem', borderRadius: '12px', fontSize: '1.4rem' }}>
                  🧭
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.3rem', color: '#fff', fontWeight: 'bold' }}>
                    Live Navigation Route: {activeDonorForRoute.name}
                  </h3>
                  <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#9ca3af' }}>
                    Donor Blood Group: <strong style={{ color: '#ff3e3e' }}>{activeDonorForRoute.bloodGroup || 'O+'}</strong> • Location: {activeDonorForRoute.address || 'Hyd Area'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setActiveDonorForRoute(null)}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.5rem', cursor: 'pointer', padding: '0.2rem 0.5rem' }}
              >
                ✕
              </button>
            </div>

            {/* Main Content Grid: Left Map + Right Directions Panel */}
            <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '2fr 1fr', overflow: 'hidden' }}>
              
              <div style={{ position: 'relative', height: '100%', minHeight: '400px' }}>
                <div id="donor-route-map" style={{ width: '100%', height: '100%' }}></div>

                <div style={{
                  position: 'absolute',
                  bottom: '1rem',
                  left: '1rem',
                  background: 'rgba(18, 22, 32, 0.9)',
                  backdropFilter: 'blur(6px)',
                  border: '1px solid rgba(0, 210, 255, 0.3)',
                  borderRadius: '10px',
                  padding: '0.75rem 1rem',
                  zIndex: 1000,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem'
                }}>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: '#9ca3af', display: 'block' }}>DISTANCE &amp; SHARING</span>
                    <strong style={{ fontSize: '1.05rem', color: activeDonorForRoute.locationConsent ? '#00d2ff' : '#fbbf24' }}>
                      {activeDonorForRoute.locationConsent
                        ? (activeDonorForRoute.distance !== undefined && activeDonorForRoute.distance !== null ? `${activeDonorForRoute.distance} km` : 'GPS Active')
                        : 'Location Sharing Disabled'}
                    </strong>
                  </div>
                  <div style={{ borderLeft: '1px solid rgba(255,255,255,0.1)', paddingLeft: '1rem' }}>
                    <span style={{ fontSize: '0.7rem', color: '#9ca3af', display: 'block' }}>LAST UPDATED</span>
                    <strong style={{ fontSize: '1.05rem', color: '#10b981' }}>
                      {activeDonorForRoute.locationConsent && activeDonorForRoute.locationUpdatedAt
                        ? new Date(activeDonorForRoute.locationUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'Unavailable'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Turn-by-Turn Navigation Steps Panel */}
              <div style={{ background: '#0d1117', padding: '1.25rem', overflowY: 'auto', borderLeft: '1px solid rgba(255, 255, 255, 0.05)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                
                <h4 style={{ margin: 0, fontSize: '1rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>🗺️</span> Route Coordination
                </h4>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {[
                    { icon: '🚩', text: `Destination Hospital / Request Point (${gpsAddress || 'Saved Coordinates'})`, dist: 'Start' },
                    { icon: '🩸', text: activeDonorForRoute.locationConsent ? `Assigned Donor: ${activeDonorForRoute.name} (${activeDonorForRoute.bloodGroup})` : `Location sharing is disabled by ${activeDonorForRoute.name}`, dist: (activeDonorForRoute.locationConsent && activeDonorForRoute.distance !== undefined && activeDonorForRoute.distance !== null) ? `${activeDonorForRoute.distance} km` : 'Private' }
                  ].map((step, idx) => (
                    <div key={idx} style={{ background: '#161b22', padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: '1.1rem' }}>{step.icon}</span>
                      <div style={{ flex: 1 }}>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: '#fff', lineHeight: 1.4 }}>{step.text}</p>
                        <span style={{ fontSize: '0.75rem', color: '#00d2ff', marginTop: '2px', display: 'block' }}>{step.dist}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <button 
                    onClick={() => {
                      setActiveDonorForMsg(activeDonorForRoute);
                      setActiveDonorForRoute(null);
                    }}
                    style={{ width: '100%', background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.75rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}
                  >
                    💬 Text / Message Donor ({activeDonorForRoute.bloodGroup})
                  </button>

                  <a 
                    href={activeDonorForRoute.location?.coordinates ? `https://www.google.com/maps/dir/?api=1&destination=${activeDonorForRoute.location.coordinates[1]},${activeDonorForRoute.location.coordinates[0]}` : `https://www.google.com/maps/dir/?api=1&destination=17.4399,78.4983`}
                    target="_blank" 
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'none', width: '100%' }}
                  >
                    <button style={{ width: '100%', background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.4)', padding: '0.75rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}>
                      🚀 Launch in Google Maps Navigation
                    </button>
                  </a>
                </div>

              </div>

            </div>
          </div>
        </div>
      )}

      {/* 🩸 Matched Donors for Member Blood Request Modal */}
      {activeRequestForDonors && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(8px)',
          zIndex: 9999,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '1rem'
        }}>
          <div style={{
            background: '#121620',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '820px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 60px rgba(0,0,0,0.9)',
            overflow: 'hidden'
          }}>
            {/* Header */}
            <div style={{
              background: 'linear-gradient(135deg, #1e293b, #0f172a)',
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              justify: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{
                  background: '#ff3e3e',
                  color: '#fff',
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  justify: 'center',
                  alignItems: 'center',
                  fontWeight: 900
                }}>
                  <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>{activeRequestForDonors.bloodGroup}</span>
                  <span style={{ fontSize: '0.65rem', opacity: 0.8, marginTop: '2px' }}>{activeRequestForDonors.unitsRequired || 1} U</span>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.3rem', color: '#fff', fontWeight: 'bold' }}>
                    🩸 Matched Donors for {activeRequestForDonors.patientName || 'Emergency Patient'}
                  </h3>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: '#9ca3af' }}>
                    Hospital: <strong>{activeRequestForDonors.hospitalName}</strong> • Needed: <strong style={{ color: '#ff3e3e' }}>{activeRequestForDonors.bloodGroup} Blood</strong>
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setActiveRequestForDonors(null)}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.5rem', cursor: 'pointer', padding: '0.2rem 0.5rem' }}
              >
                ✕
              </button>
            </div>

            {/* Matched Donors Stream (Real Backend AI + 30 KM + Eligibility Results) */}
            <div style={{ flex: 1, padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem', background: '#0d1117' }}>
              {isModalMatchesLoading ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#9ca3af' }}>
                  <p style={{ fontSize: '1rem', margin: 0 }}>Running AI compatibility, eligibility, and 30 KM distance matching...</p>
                </div>
              ) : modalMatchesError ? (
                <div style={{ textAlign: 'center', padding: '2rem 1rem', color: '#fca5a5' }}>
                  <p style={{ fontSize: '1rem', margin: 0 }}>{modalMatchesError}</p>
                </div>
              ) : modalMatchedDonors.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#fca5a5' }}>
                  <p style={{ fontSize: '1.1rem', margin: 0, fontWeight: 600 }}>No compatible donors found within 30 KM.</p>
                </div>
              ) : (
                modalMatchedDonors.map((match) => {
                  const donor = match.donor || {};
                  const lastLocText = match.lastLocationUpdate || donor.locationUpdatedAt
                    ? new Date(match.lastLocationUpdate || donor.locationUpdatedAt).toLocaleString()
                    : 'Not recorded';
                  const hasConsentCoords = Boolean(donor.locationConsent && Array.isArray(donor.coordinates));

                  return (
                  <div key={donor._id || donor.id} style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                      <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#ff3e3e', width: '48px', height: '48px', borderRadius: '50%', display: 'flex', justifyContent: 'center', alignItems: 'center', fontWeight: 800, fontSize: '1.1rem' }}>
                        {donor.bloodGroup}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 'bold', color: '#fff' }}>{donor.name}</h4>
                          {match.aiMatchPercentage !== null && match.aiMatchPercentage !== undefined && (
                            <span style={{ background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                              🤖 {match.aiMatchPercentage}% AI Match
                            </span>
                          )}
                          <span style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                            🟢 {match.availabilityStatus || 'Available'}
                          </span>
                        </div>
                        <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.84rem', color: '#9ca3af' }}>
                          📍 {donor.address || 'Registered Area'} • Distance: <strong style={{ color: '#00d2ff' }}>{match.distanceKm} km</strong> • 🕒 Updated: <strong style={{ color: '#d1d5db' }}>{lastLocText}</strong>
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <button 
                        onClick={() => {
                          const reqPatient = activeRequestForDonors.patientName || 'Emergency Patient';
                          const reqGrp = activeRequestForDonors.bloodGroup;
                          const reqHosp = activeRequestForDonors.hospitalName || 'Emergency Trauma Center';
                          setActiveDonorForMsg(donor);
                          handleSendDonorMessage(`🚨 EMERGENCY REQUEST: Need ${activeRequestForDonors.unitsRequired || 1} units of ${reqGrp} blood for ${reqPatient} at ${reqHosp}. Are you available?`);
                          setActiveRequestForDonors(null);
                        }}
                        style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.6rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        💬 Text Request to Donor
                      </button>
                      <button 
                        onClick={() => {
                          setSelectedDonorForRequest(donor);
                          setDirectReqHospital(activeRequestForDonors?.hospitalName || 'Hospital');
                          setDirectReqUnits(activeRequestForDonors?.unitsRequired || 1);
                          setDirectReqUrgency(activeRequestForDonors?.urgency || 'Critical');
                          setDirectReqPhone(user?.phone || '');
                          setSendRequestModalOpen(true);
                        }}
                        style={{ background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.6rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', boxShadow: '0 4px 12px rgba(255, 62, 62, 0.25)' }}
                      >
                        🩸 Send Blood Request
                      </button>
                      <button 
                        disabled={!hasConsentCoords}
                        onClick={() => {
                          setActiveDonorForRoute({ ...donor, location: { type: 'Point', coordinates: donor.coordinates }, distance: match.distanceKm });
                          setActiveRequestForDonors(null);
                        }}
                        style={{ background: hasConsentCoords ? '#1e293b' : '#111827', color: hasConsentCoords ? '#00d2ff' : '#6b7280', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.6rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: hasConsentCoords ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        {hasConsentCoords ? '🗺️ Track Live Route' : '🔒 GPS Private'}
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* DIRECT BLOOD REQUEST MODAL */}
      {sendRequestModalOpen && selectedDonorForRequest && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', zIndex: 2000, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}>
          <div style={{ background: '#121620', border: '1px solid rgba(255, 62, 62, 0.3)', borderRadius: '20px', padding: '2.25rem', maxWidth: '560px', width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,0.8)' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span style={{ fontSize: '1.8rem' }}>🩸</span>
                <div>
                  <h3 style={{ fontSize: '1.35rem', margin: 0, color: '#fff', fontWeight: 'bold' }}>Send Blood Request</h3>
                  <span style={{ fontSize: '0.8rem', color: '#ff3e3e', fontWeight: 600 }}>Create Real MongoDB Request & Donor Notification</span>
                </div>
              </div>
              <button 
                onClick={() => setSendRequestModalOpen(false)} 
                style={{ background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)', color: '#9ca3af', width: '32px', height: '32px', borderRadius: '50%', fontSize: '1rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center' }}
              >
                ✕
              </button>
            </div>

            <div style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', padding: '1rem', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong style={{ color: '#fff', fontSize: '1.05rem', display: 'block' }}>Target Donor: {selectedDonorForRequest.name}</strong>
                <span style={{ fontSize: '0.8rem', color: '#9ca3af' }}>📍 {selectedDonorForRequest.address || 'Registered Location'} • Phone: {selectedDonorForRequest.phone || 'N/A'}</span>
              </div>
              <span style={{ background: '#b91c1c', color: '#fff', padding: '0.3rem 0.75rem', borderRadius: '8px', fontWeight: 900, fontSize: '1.1rem' }}>
                {selectedDonorForRequest.bloodGroup || 'O+'}
              </span>
            </div>

            <form onSubmit={handleSendDirectBloodRequest} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <div>
                <label style={{ color: '#9ca3af', fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Hospital Name / Location *</label>
                <input 
                  type="text" 
                  value={directReqHospital} 
                  onChange={e => setDirectReqHospital(e.target.value)} 
                  style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '8px', width: '100%' }}
                  required 
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ color: '#9ca3af', fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Units Required *</label>
                  <input 
                    type="number" 
                    min="1" 
                    max="10" 
                    value={directReqUnits} 
                    onChange={e => setDirectReqUnits(parseInt(e.target.value) || 1)} 
                    style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '8px', width: '100%' }}
                    required 
                  />
                </div>

                <div>
                  <label style={{ color: '#9ca3af', fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Urgency Level</label>
                  <select 
                    value={directReqUrgency} 
                    onChange={e => setDirectReqUrgency(e.target.value)} 
                    style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '8px', width: '100%' }}
                  >
                    <option value="Normal">Normal</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ color: '#9ca3af', fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Contact Phone *</label>
                <input 
                  type="tel" 
                  value={directReqPhone} 
                  onChange={e => setDirectReqPhone(e.target.value)} 
                  style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '8px', width: '100%' }}
                  required 
                />
              </div>

              <div>
                <label style={{ color: '#9ca3af', fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.3rem' }}>Emergency Notes / Patient Instructions</label>
                <textarea 
                  value={directReqNotes} 
                  onChange={e => setDirectReqNotes(e.target.value)} 
                  rows="3" 
                  placeholder="Enter patient details, ward room number, or special instructions for donor..."
                  style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.75rem 1rem', borderRadius: '8px', width: '100%', resize: 'none' }}
                ></textarea>
              </div>

              <button 
                type="submit" 
                disabled={isSendingDirectReq} 
                style={{ 
                  background: '#ff3e3e', 
                  color: '#fff', 
                  border: 'none', 
                  padding: '1rem', 
                  borderRadius: '10px', 
                  fontWeight: 'bold', 
                  fontSize: '1.05rem', 
                  cursor: isSendingDirectReq ? 'wait' : 'pointer', 
                  marginTop: '0.5rem', 
                  boxShadow: '0 6px 20px rgba(255,62,62,0.35)',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: '0.5rem'
                }}
              >
                {isSendingDirectReq ? 'Sending Request...' : '🩸 SEND BLOOD REQUEST NOW'}
              </button>
            </form>

          </div>
        </div>
      )}

      {/* Mobile App Link & QR Code Modal */}
      {showMobileLinkModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999999,
          padding: '1rem'
        }}>
          <div style={{
            background: '#121620',
            border: '1px solid rgba(16, 185, 129, 0.5)',
            borderRadius: '20px',
            maxWidth: '500px',
            width: '100%',
            padding: '2rem',
            boxShadow: '0 25px 50px rgba(0,0,0,0.85), 0 0 35px rgba(16, 185, 129, 0.25)',
            color: '#fff',
            position: 'relative'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.35rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800 }}>
                <span>📱</span> Mobile App Link & QR Code
              </h3>
              <button 
                onClick={() => setShowMobileLinkModal(false)}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.8rem', cursor: 'pointer', lineHeight: 1 }}
              >
                &times;
              </button>
            </div>

            <p style={{ margin: '0 0 1.25rem', fontSize: '0.9rem', color: '#9ca3af', lineHeight: 1.5 }}>
              Scan this QR code with your mobile camera or copy the network URL below while connected to your Wi-Fi:
            </p>

            {/* QR Code Container */}
            <div style={{ textAlign: 'center', margin: '0 auto 1.25rem', background: '#fff', padding: '1.25rem', borderRadius: '16px', display: 'table' }}>
              <img 
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(mobileWebUrl)}`} 
                alt="LifeLink Mobile QR Code" 
                style={{ width: '200px', height: '200px', display: 'block' }} 
              />
              <span style={{ display: 'block', marginTop: '0.5rem', fontSize: '0.75rem', color: '#111827', fontWeight: 'bold' }}>
                Scan to Open on Mobile Phone
              </span>
            </div>

            {/* URL Link Box */}
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.5rem', 
              background: '#0a0c10', 
              border: '1px solid #334155', 
              borderRadius: '10px', 
              padding: '0.6rem 0.85rem', 
              marginBottom: '1rem' 
            }}>
              <input 
                readOnly 
                value={mobileWebUrl} 
                style={{ 
                  background: 'transparent', 
                  border: 'none', 
                  color: '#00d2ff', 
                  fontSize: '1rem', 
                  fontWeight: 'bold', 
                  flex: 1, 
                  outline: 'none' 
                }} 
              />
              <button 
                onClick={() => {
                  navigator.clipboard.writeText(mobileWebUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2500);
                }}
                style={{ 
                  background: copiedLink ? '#10b981' : '#2563eb', 
                  color: '#fff', 
                  border: 'none', 
                  borderRadius: '6px', 
                  padding: '0.45rem 0.9rem', 
                  fontSize: '0.85rem', 
                  fontWeight: 'bold', 
                  cursor: 'pointer',
                  transition: 'background 0.2s'
                }}
              >
                {copiedLink ? '✓ Copied!' : '📋 Copy Link'}
              </button>
            </div>

            {/* Flutter Web note */}
            <div style={{ background: 'rgba(255, 62, 62, 0.1)', border: '1px solid rgba(255, 62, 62, 0.3)', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '0.85rem', color: '#fca5a5', marginBottom: '1.25rem' }}>
              <strong>📲 Flutter Mobile App:</strong> Port 8080: <a href={flutterWebUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd', textDecoration: 'underline', fontWeight: 'bold' }}>{flutterWebUrl}</a>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <a
                href={mobileWebUrl}
                target="_blank"
                rel="noreferrer"
                style={{ 
                  background: '#10b981', 
                  color: '#000', 
                  textDecoration: 'none', 
                  borderRadius: '8px', 
                  padding: '0.55rem 1.25rem', 
                  fontWeight: 'bold', 
                  fontSize: '0.85rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}
              >
                🚀 Open Network Link
              </a>
              <button 
                onClick={() => setShowMobileLinkModal(false)}
                style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.55rem 1.25rem', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Blood Request Details Modal (Donor Inspection) */}
      <RequestDetailsModal
        request={selectedRequestForDetails}
        isDonor={isDonor}
        currentUserId={currentUserId}
        eligibilityInfo={eligibilityInfo}
        user={user}
        gpsLat={gpsLat}
        gpsLon={gpsLon}
        onClose={() => setSelectedRequestForDetails(null)}
        onAccept={handleAcceptBloodRequest}
        onReject={(reqId) => handleDonorRespond(reqId, 'reject')}
        onChatRequester={(reqObj) => setActiveDonorForMsg(reqObj)}
      />

      {/* Previous Blood Request Details Modal (Request Blood User History Inspection) */}
      {selectedHistoryRequest && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)', zIndex: 999998, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}>
          <div style={{ background: '#121620', border: '1px solid rgba(0, 210, 255, 0.35)', borderRadius: '18px', maxWidth: '560px', width: '100%', padding: '1.75rem', color: '#fff', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
              <div>
                <span style={{ fontSize: '0.72rem', color: '#00d2ff', fontWeight: 800, letterSpacing: '0.8px' }}>REQUEST & DONATION RECORD</span>
                <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.25rem' }}>
                  🏥 {selectedHistoryRequest.hospitalName} ({selectedHistoryRequest.bloodGroup})
                </h3>
              </div>
              <button onClick={() => setSelectedHistoryRequest(null)} style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.35rem', cursor: 'pointer' }}>✕</button>
            </div>

            <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.15rem', border: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.88rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#9ca3af' }}>Final Status</span>
                <strong style={{ color: selectedHistoryRequest.status === 'Completed' ? '#10b981' : selectedHistoryRequest.status === 'Rejected' ? '#ef4444' : '#facc15' }}>
                  {selectedHistoryRequest.status}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#9ca3af' }}>Blood Group & Units</span>
                <strong style={{ color: '#ff3e3e' }}>{selectedHistoryRequest.bloodGroup} • {selectedHistoryRequest.unitsRequired || 1} unit(s)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                <span style={{ color: '#9ca3af' }}>Hospital Address</span>
                <strong style={{ textAlign: 'right' }}>{selectedHistoryRequest.hospitalAddress || selectedHistoryRequest.readableAddress || 'Recorded on request'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#9ca3af' }}>Assigned Donor</span>
                <strong>
                  {selectedHistoryRequest._resolvedDonor
                    ? `${selectedHistoryRequest._resolvedDonor.name} (${selectedHistoryRequest._resolvedDonor.bloodGroup || selectedHistoryRequest.bloodGroup})`
                    : 'Not assigned'}
                </strong>
              </div>
              {selectedHistoryRequest.createdAt && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#9ca3af' }}>Requested On</span>
                  <span>{new Date(selectedHistoryRequest.createdAt).toLocaleString()}</span>
                </div>
              )}
              {selectedHistoryRequest.linkedDonation && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <span style={{ color: '#9ca3af' }}>Verified Certificate ID</span>
                    <strong style={{ color: '#00d2ff' }}>{selectedHistoryRequest.linkedDonation.certificateId || 'Issued'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#9ca3af' }}>Donation Verified Date</span>
                    <strong style={{ color: '#10b981' }}>
                      {selectedHistoryRequest.linkedDonation.donationDate
                        ? new Date(selectedHistoryRequest.linkedDonation.donationDate).toLocaleString()
                        : 'Confirmed'}
                    </strong>
                  </div>
                </>
              )}
              {selectedHistoryRequest.completionVerification && (
                <div style={{ paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: '0.82rem', color: '#9ca3af', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <span>
                    Patient Confirmation Status:{' '}
                    <strong style={{ color: selectedHistoryRequest.completionVerification.patientConfirmationStatus === 'Patient Confirmed' ? '#10b981' : '#facc15' }}>
                      {selectedHistoryRequest.completionVerification.patientConfirmationStatus || (selectedHistoryRequest.completionVerification.requesterConfirmed ? 'Patient Confirmed' : 'Pending Patient Confirmation')}
                    </strong>
                  </span>
                  {selectedHistoryRequest.completionVerification.requesterConfirmedAt && (
                    <span>Confirmed At: {new Date(selectedHistoryRequest.completionVerification.requesterConfirmedAt).toLocaleString()}</span>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
              {isUser &&
                ['Accepted', 'Collected'].includes(selectedHistoryRequest.status) &&
                selectedHistoryRequest.completionVerification?.patientConfirmationStatus !== 'Patient Confirmed' &&
                selectedHistoryRequest.completionVerification?.patientConfirmationStatus !== 'Not Received' && (
                  <>
                    <button
                      onClick={() => {
                        const reqToConfirm = selectedHistoryRequest;
                        setSelectedHistoryRequest(null);
                        setPatientConfirmTarget({ request: reqToConfirm, mode: 'confirm' });
                      }}
                      style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.5rem 1.05rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      ✓ Confirm Blood Received
                    </button>
                    <button
                      onClick={() => {
                        const reqToConfirm = selectedHistoryRequest;
                        setSelectedHistoryRequest(null);
                        setPatientConfirmTarget({ request: reqToConfirm, mode: 'not_received' });
                      }}
                      style={{ background: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.45)', padding: '0.5rem 0.95rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      ✕ Not Received
                    </button>
                  </>
                )}
              <button onClick={() => setSelectedHistoryRequest(null)} style={{ background: '#334155', color: '#fff', border: 'none', padding: '0.5rem 1.15rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Patient-Initiated OTP Donation Confirmation Modal */}
      {patientConfirmTarget && (
        <PatientOtpConfirmModal
          request={patientConfirmTarget.request}
          initialMode={patientConfirmTarget.mode || 'confirm'}
          apiBase={API_BASE}
          token={token}
          onUnauthorized={handleLogout}
          onCompleted={() => {
            setPatientConfirmTarget(null);
            refreshStep7DonationState();
            fetchRequestHistory();
          }}
          onClose={() => setPatientConfirmTarget(null)}
        />
      )}

      {/* Digital Donation Certificate Modal */}
      {selectedCertificate && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)', zIndex: 999999, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}>
          <div style={{ background: '#121620', border: '2px solid #00d2ff', borderRadius: '20px', maxWidth: '560px', width: '100%', padding: '2.25rem', boxShadow: '0 25px 60px rgba(0, 210, 255, 0.25)', color: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: '#00d2ff', fontWeight: 800, letterSpacing: '1px' }}>LIFELINK AI VERIFIED CREDENTIAL</span>
                <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.4rem', color: '#fff' }}>📜 Digital Blood Donation Certificate</h3>
              </div>
              <button onClick={() => setSelectedCertificate(null)} style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.5rem', cursor: 'pointer' }}>✕</button>
            </div>

            <div style={{ background: '#0a0c10', borderRadius: '14px', padding: '1.5rem', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Certificate ID</span>
                <strong style={{ color: '#00d2ff' }}>{selectedCertificate.certificateId}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Donor Name</span>
                <strong>{selectedCertificate.donorName}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Blood Group & Type</span>
                <strong style={{ color: '#ff3e3e' }}>{selectedCertificate.bloodGroup} • {selectedCertificate.donationType}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Hospital / Center</span>
                <strong>{selectedCertificate.hospitalName}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Donation Date</span>
                <strong>{new Date(selectedCertificate.donationDate).toLocaleDateString()}</strong>
              </div>
              {selectedCertificate.nextEligibleDate && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Next Eligible Date</span>
                  <strong style={{ color: '#10b981' }}>{new Date(selectedCertificate.nextEligibleDate).toLocaleDateString()}</strong>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button onClick={() => window.print()} style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.55rem 1.15rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
                🖨️ Print Certificate
              </button>
              <button onClick={() => setSelectedCertificate(null)} style={{ background: '#334155', color: '#fff', border: 'none', padding: '0.55rem 1.15rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
