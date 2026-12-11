
import { useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { io } from 'socket.io-client';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Brand from './Brand.jsx';
import CivicButton from './CivicButton.jsx';
import CivicPanel from './CivicPanel.jsx';
import GlobalVideoBackground from './GlobalVideoBackground.jsx';
import {
  Activity, AlertTriangle, ArrowRight, Bell, Building2, CheckCircle2, ClipboardList,
  Clock3, Crown, Eye, EyeOff, ImagePlus, LayoutDashboard, LogOut, MapPin,
  MessageCircle, PlusCircle, Search, ShieldCheck, Sparkles, UserCircle, UserRound, Users,
  UploadCloud, X
} from 'lucide-react';

const RAW_API = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api').trim().replace(/\/+$/, '');
const API = RAW_API.endsWith('/api') ? RAW_API : `${RAW_API}/api`;
const SOCKET_URL = API.replace(/\/api$/, '');
function toCitizenReport(complaint) {
  const status = normalizeComplaintStatus(complaint.status);
  const history = Array.isArray(complaint.history) && complaint.history.length
    ? complaint.history.map(entry => ({
      ...entry,
      status: normalizeComplaintStatus(entry.status) || entry.status
    }))
    : [{ status, note: 'Complaint submitted.', changedAt: complaint.createdAt }];

  return {
    id: complaint.complaintId || `CE-LEGACY-${complaint._id.toUpperCase()}`,
    databaseId: complaint._id,
    recordId: complaint.complaintId || complaint._id,
    title: complaint.title,
    area: complaint.location,
    category: complaint.category,
    priority: complaint.priority || 'Normal',
    description: complaint.description || '',
    status,
    landmark: complaint.landmark || '',
    evidence: complaint.evidence || [],
    evidenceRequests: complaint.evidenceRequests || [],
    messages: complaint.messages || [],
    date: new Date(complaint.createdAt).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }),
    history
  };
}

const complaintStatusLabels = Object.freeze({
  SUBMITTED: 'Submitted',
  PENDING_REVIEW: 'Pending Review',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  MORE_INFORMATION_REQUIRED: 'More Information Required',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed'
});

const legacyComplaintStatusCodes = Object.freeze({
  submitted: 'SUBMITTED',
  'pending review': 'PENDING_REVIEW',
  received: 'PENDING_REVIEW',
  reopened: 'PENDING_REVIEW',
  accepted: 'ACCEPTED',
  rejected: 'REJECTED',
  'more information required': 'MORE_INFORMATION_REQUIRED',
  assigned: 'ASSIGNED',
  'under investigation': 'IN_PROGRESS',
  'under review': 'IN_PROGRESS',
  'in progress': 'IN_PROGRESS',
  resolved: 'RESOLVED',
  'citizen feedback': 'RESOLVED',
  closed: 'CLOSED'
});

function normalizeComplaintStatus(status) {
  if (typeof status !== 'string') return null;
  const normalized = status.trim().toUpperCase();
  return complaintStatusLabels[normalized]
    ? normalized
    : legacyComplaintStatusCodes[status.trim().toLowerCase()] || null;
}

function complaintStatusLabel(status) {
  const normalized = normalizeComplaintStatus(status);
  return complaintStatusLabels[normalized] || status || 'Unknown';
}

function clientRole(role) {
  const normalized = String(role || '').toUpperCase();
  if (normalized === 'ADMIN') return 'SUPER_ADMIN';
  if (normalized === 'OFFICER') return 'COMPLAINT_OFFICER';
  if (['CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN'].includes(normalized)) return normalized;
  return null;
}

const authRoles = [
  { id: 'CITIZEN', label: 'Citizen', description: 'Report and track local issues', Icon: UserRound },
  { id: 'COMPLAINT_OFFICER', label: 'Complaint Officer', description: 'Review and resolve reports', Icon: ShieldCheck },
  { id: 'SUPER_ADMIN', label: 'Super Admin', description: 'Manage CivicEye operations', Icon: Crown }
];

function dashboardPath(role) {
  if (role === 'CITIZEN') return '/citizen';
  if (role === 'COMPLAINT_OFFICER') return '/officer';
  if (role === 'SUPER_ADMIN') return '/admin';
  return '/';
}

function roleFromPath(pathname) {
  const slug = pathname.split('/')[2];
  if (slug === 'citizen') return 'CITIZEN';
  if (slug === 'officer') return 'COMPLAINT_OFFICER';
  if (slug === 'admin') return 'SUPER_ADMIN';
  return null;
}

function roleSlug(role) {
  if (role === 'COMPLAINT_OFFICER') return 'officer';
  if (role === 'SUPER_ADMIN') return 'admin';
  return 'citizen';
}

async function apiRequest(path, options = {}) {
  const token = localStorage.getItem('civiceye_token');
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };
  const response = await fetch(`${API}${path}`, { ...options, headers });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The server returned an invalid response.');
  }
  if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
  return data;
}

function useNotificationFeed(onNewNotification) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const unreadById = useRef(new Map());
  const token = localStorage.getItem('civiceye_token');
  const notificationHandler = useRef(onNewNotification);

  useEffect(() => {
    notificationHandler.current = onNewNotification;
  }, [onNewNotification]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    const refresh = async () => {
      try {
        const data = await apiRequest('/notifications');
        if (active) {
          setNotifications(data.notifications || []);
          unreadById.current = new Map((data.notifications || []).map(item => [item.id, !item.readAt]));
          setUnreadCount(data.unreadCount || 0);
        }
      } catch (error) {
        if (active) console.error('Unable to load notifications:', error.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    refresh();
    const socket = io(SOCKET_URL, { auth: { token }, reconnection: true });
    const onNotification = notification => {
      if (!active) return;
      if (!unreadById.current.has(notification.id)) {
        unreadById.current.set(notification.id, !notification.readAt);
        if (!notification.readAt) setUnreadCount(count => count + 1);
      }
      setNotifications(previous => [notification, ...previous.filter(item => item.id !== notification.id)].slice(0, 100));
      notificationHandler.current?.(notification);
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        const alert = new window.Notification(notification.title, { body: notification.body });
        alert.onclick = () => window.focus();
      }
    };
    socket.on('notification', onNotification);
    socket.on('connect', refresh);

    return () => {
      active = false;
      socket.off('notification', onNotification);
      socket.off('connect', refresh);
      socket.disconnect();
    };
  }, [token]);

  const markRead = async notificationId => {
    const data = await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH'
    });
    if (unreadById.current.get(notificationId) === true) {
      unreadById.current.set(notificationId, false);
      setUnreadCount(count => Math.max(0, count - 1));
    }
    setNotifications(previous => previous.map(item => (
      item.id === notificationId ? { ...item, readAt: data.notification.readAt } : item
    )));
  };

  const markAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'PATCH' });
    const readAt = new Date().toISOString();
    unreadById.current = new Map([...unreadById.current.keys()].map(id => [id, false]));
    setUnreadCount(0);
    setNotifications(previous => previous.map(item => ({ ...item, readAt })));
  };

  return {
    notifications,
    loading,
    unreadCount,
    markRead,
    markAllRead
  };
}

function NotificationCenter({ onSelect, onNewNotification }) {
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(
    typeof window !== 'undefined' && 'Notification' in window
      ? window.Notification.permission
      : 'unsupported'
  );
  const { notifications, loading, unreadCount, markRead, markAllRead } = useNotificationFeed(onNewNotification);

  async function enableDesktopNotifications() {
    if (!('Notification' in window)) {
      setPermission('unsupported');
      return;
    }
    setPermission(await window.Notification.requestPermission());
  }

  async function selectNotification(notification) {
    if (!notification.readAt) {
      try {
        await markRead(notification.id);
      } catch (error) {
        console.error('Unable to mark notification as read:', error.message);
      }
    }
    setOpen(false);
    onSelect?.(notification);
  }

  return (
    <div className="notification-center">
      <button
        type="button"
        className="dash-bell"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <Bell size={18} />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      {open && <div className="notification-popover">
        <div className="notification-popover-heading">
          <strong>Notifications</strong>
          {unreadCount > 0 && (
            <button type="button" onClick={() => markAllRead().catch(error => console.error(error.message))}>
              Mark all read
            </button>
          )}
        </div>
        {permission === 'default' && (
          <button type="button" className="notification-permission" onClick={enableDesktopNotifications}>
            Enable desktop alerts
          </button>
        )}
        {loading ? <p className="notification-empty">Loading notifications…</p>
          : notifications.length === 0 ? <p className="notification-empty">You’re all caught up.</p>
            : <ul>
              {notifications.map(notification => (
                <li key={notification.id} className={!notification.readAt ? 'unread' : ''}>
                  <button type="button" onClick={() => selectNotification(notification)}>
                    <b>{notification.title}</b>
                    <span>{notification.body}</span>
                    <time>{new Date(notification.createdAt).toLocaleString()}</time>
                  </button>
                </li>
              ))}
            </ul>}
      </div>}
    </div>
  );
}

const evidenceMimeByExtension = new Map([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm']
]);

function EvidencePicker({ files, onChange, disabled = false }) {
  const inputId = useId();
  const [error, setError] = useState('');

  function replaceFile(fileId, replacement) {
    const current = files.find(item => item.id === fileId);
    if (!current || !replacement) return;
    const extension = replacement.name.split('.').pop()?.toLowerCase();
    const expectedMime = evidenceMimeByExtension.get(extension);
    if (!expectedMime || replacement.type !== expectedMime || (replacement.type.startsWith('image/') && replacement.size > 8 * 1024 * 1024) || (replacement.type.startsWith('video/') && replacement.size > 25 * 1024 * 1024)) {
      setError('Use JPG, JPEG, PNG, WEBP, MP4, or WEBM files. Photos must be 8 MB or less and videos 25 MB or less.');
      return;
    }
    if ((replacement.type.startsWith('video/') ? 'video' : 'image') !== current.kind) {
      setError('Replace an image with an image, or a video with a video.');
      return;
    }
    const totalSize = files.reduce((total, item) => total + item.file.size, 0) - current.file.size + replacement.size;
    if (totalSize > 50 * 1024 * 1024) {
      setError('The total upload size must be 50 MB or smaller.');
      return;
    }
    URL.revokeObjectURL(current.preview);
    previewUrls.current.delete(current.preview);
    const preview = URL.createObjectURL(replacement);
    previewUrls.current.add(preview);
    onChange(files.map(item => item.id === fileId
      ? { ...item, file: replacement, preview, caption: item.caption }
      : item));
    setError('');
  }
  const previewUrls = useRef(new Set());

  useEffect(() => () => {
    previewUrls.current.forEach(url => URL.revokeObjectURL(url));
    previewUrls.current.clear();
  }, []);

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    setError('');
    if (!incoming.length) return;
    if (files.length + incoming.length > 6) {
      setError('Upload no more than 6 files per complaint.');
      return;
    }
    const videoCount = files.filter(item => item.kind === 'video').length
      + incoming.filter(file => file.type.startsWith('video/')).length;
    if (videoCount > 2) {
      setError('Upload no more than 2 videos per complaint.');
      return;
    }
    const combinedSize = files.reduce((total, item) => total + item.file.size, 0)
      + incoming.reduce((total, file) => total + file.size, 0);
    if (combinedSize > 50 * 1024 * 1024) {
      setError('The total upload size must be 50 MB or smaller.');
      return;
    }

    const invalid = incoming.find(file => {
      const extension = file.name.split('.').pop()?.toLowerCase();
      const expectedMime = evidenceMimeByExtension.get(extension);
      if (!expectedMime || file.type !== expectedMime) return true;
      if (file.type.startsWith('image/') && file.size > 8 * 1024 * 1024) return true;
      if (file.type.startsWith('video/') && file.size > 25 * 1024 * 1024) return true;
      return false;
    });
    if (invalid) {
      setError('Use JPG, JPEG, PNG, WEBP, MP4, or WEBM files. Photos must be 8 MB or less and videos 25 MB or less.');
      return;
    }

    const newItems = incoming.map(file => {
      const preview = URL.createObjectURL(file);
      previewUrls.current.add(preview);
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        caption: '',
        kind: file.type.startsWith('image/') ? 'image' : 'video',
        preview
      };
    });
    onChange([...files, ...newItems]);
  }

  function removeFile(fileId) {
    const item = files.find(file => file.id === fileId);
    if (item) {
      URL.revokeObjectURL(item.preview);
      previewUrls.current.delete(item.preview);
    }
    onChange(files.filter(file => file.id !== fileId));
  }

  function updateCaption(fileId, caption) {
    onChange(files.map(item => item.id === fileId ? { ...item, caption } : item));
  }

  return (
    <div className="evidence-uploader">
      <input
        id={inputId}
        className="evidence-file-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
        multiple
        disabled={disabled}
        onChange={event => {
          addFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <label
        className="evidence-dropzone"
        htmlFor={inputId}
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          event.preventDefault();
          if (!disabled) addFiles(event.dataTransfer.files);
        }}
      >
        <UploadCloud size={22} />
        <span><b>Drag and drop photos or videos</b><small>or browse your device · JPG, PNG, WEBP, MP4, WEBM</small></span>
        <span className="evidence-browse">Browse files</span>
      </label>
      {error && <p className="form-error evidence-error" role="alert">{error}</p>}
      {files.length > 0 && <div className="evidence-preview-grid">
        {files.map(item => (
          <div className="evidence-preview" key={item.id}>
            {item.kind === 'image'
              ? <img src={item.preview} alt={item.caption || item.file.name} />
              : <video src={item.preview} controls muted playsInline aria-label={`Preview ${item.file.name}`} />}
            <button type="button" className="evidence-remove" aria-label={`Remove ${item.file.name}`} onClick={() => removeFile(item.id)}>
              <X size={15} />
            </button>
            <input
              id={`${inputId}-replace-${item.id}`}
              className="evidence-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              disabled={disabled}
              onChange={event => {
                replaceFile(item.id, event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <label className="evidence-replace" htmlFor={`${inputId}-replace-${item.id}`}>Replace</label>
            <label>
              <span>{item.file.name}</span>
              <input
                type="text"
                maxLength="240"
                value={item.caption}
                placeholder="Add a caption"
                disabled={disabled}
                onChange={event => updateCaption(item.id, event.target.value)}
              />
            </label>
          </div>
        ))}
      </div>}
    </div>
  );
}

function EvidenceGallery({ complaintId, evidence = [] }) {
  if (!evidence.length) return null;
  return (
    <div className="evidence-gallery" aria-label="Complaint evidence">
      {evidence.map(file => (
        <EvidencePreview key={file.id || file._id} complaintId={complaintId} file={file} />
      ))}
    </div>
  );
}

function EvidencePreview({ complaintId, file }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    const token = localStorage.getItem('civiceye_token');
    fetch(`${API}/complaints/${encodeURIComponent(complaintId)}/evidence/${encodeURIComponent(file.id || file._id)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    }).then(response => {
      if (!response.ok) throw new Error('Evidence is unavailable.');
      return response.blob();
    }).then(blob => {
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(fetchError => {
      if (!controller.signal.aborted) setError(fetchError.message);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [complaintId, file.id, file._id]);

  if (error) return <p className="evidence-unavailable">{error}</p>;
  if (!url) return <span className="evidence-loading">Loading evidence…</span>;
  return (
    <figure>
      {file.kind === 'video'
        ? <video src={url} controls preload="metadata" />
        : <img src={url} alt={file.caption || file.fileName} />}
      <figcaption>{file.caption || file.fileName}</figcaption>
    </figure>
  );
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const reducedMotion = useReducedMotion();
  const [selectedAuthRole, setSelectedAuthRole] = useState('CITIZEN');
  const [showPassword,setShowPassword] = useState(false);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [success,setSuccess] = useState('');
  const [form,setForm] = useState({name:'',email:'',password:''});
  const [nameParts, setNameParts] = useState({ firstName: '', lastName: '' });
  const [confirmPassword, setConfirmPassword] = useState('');
  const [officerForm, setOfficerForm] = useState({ officerId: '', departmentId: '' });
  const [setupSecret, setSetupSecret] = useState('');
  const [registrationDepartments, setRegistrationDepartments] = useState([]);
  const [registrationDepartmentsLoading, setRegistrationDepartmentsLoading] = useState(false);
  const [registrationDepartmentsError, setRegistrationDepartmentsError] = useState('');
  const [setupAvailable, setSetupAvailable] = useState(null);
  const [user,setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(() => Boolean(localStorage.getItem('civiceye_token')));
  const setupPage = location.pathname === '/setup/admin';
  const registrationPage = location.pathname.startsWith('/register/');
  const rolePage = location.pathname.startsWith('/login/') || registrationPage;
  const routeRole = rolePage ? roleFromPath(location.pathname) : null;
  const authRole = setupPage ? 'SUPER_ADMIN' : routeRole || selectedAuthRole;
  const registrationMode = registrationPage || setupPage;
  const roleName = authRoles.find(role => role.id === authRole)?.label || 'Citizen';
  const checkAdminSetup = setupPage || authRole === 'SUPER_ADMIN';

  useEffect(() => {
    let active = true;
    if (location.pathname === '/register/officer') {
      setRegistrationDepartments([]);
      setRegistrationDepartmentsError('');
      setRegistrationDepartmentsLoading(true);
      setOfficerForm(previous => ({ ...previous, departmentId: '' }));
      fetch(`${API}/auth/departments`).then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to load departments.');
        if (!Array.isArray(data.departments)) throw new Error('The department response is invalid.');
        if (active) {
          setRegistrationDepartments(data.departments.filter(department => (
            department?._id && department.name && department.isActive === true
          )));
        }
      }).catch(loadError => {
        if (active) setRegistrationDepartmentsError(loadError.message || 'Unable to load departments.');
      }).finally(() => {
        if (active) setRegistrationDepartmentsLoading(false);
      });
    }
    if (checkAdminSetup) {
      setSetupAvailable(null);
      fetch(`${API}/auth/setup-status`).then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to check Super Admin setup.');
        if (active) setSetupAvailable(Boolean(data.available));
      }).catch(loadError => {
        if (active) {
          setSetupAvailable(false);
          setError(loadError.message);
        }
      });
    }
    return () => { active = false; };
  }, [location.pathname, checkAdminSetup]);

  useEffect(() => {
    const token = localStorage.getItem('civiceye_token');
    if (!token) {
      setAuthChecking(false);
      return undefined;
    }
    let active = true;
    apiRequest('/auth/me').then(data => {
      if (active && data.user) {
        const role = clientRole(data.user.role);
        if (!role) throw new Error('This account has no permitted CivicEye role.');
        setUser({ ...data.user, role });
        localStorage.setItem('civiceye_user', JSON.stringify({ ...data.user, role }));
      }
    }).catch(() => {
      localStorage.removeItem('civiceye_token');
      localStorage.removeItem('civiceye_user');
    }).finally(() => {
      if (active) setAuthChecking(false);
    });
    return () => { active = false; };
  }, []);

  async function submitAuth(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (registrationMode) {
      if (!nameParts.firstName.trim() || !nameParts.lastName.trim()) {
        setError('Enter your first and last name.');
        return;
      }
      if (form.password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (authRole === 'COMPLAINT_OFFICER' && !registrationDepartments.some(
        department => department._id === officerForm.departmentId
      )) {
        setError('Select an active department before creating the account.');
        return;
      }
    }
    setLoading(true);
    try {
      const endpoint = setupPage
        ? '/auth/setup-admin'
        : registrationMode
          ? authRole === 'COMPLAINT_OFFICER' ? '/auth/register/officer' : '/auth/register'
          : '/auth/login';
      const fullName = `${nameParts.firstName.trim()} ${nameParts.lastName.trim()}`.trim();
      const payload = setupPage
        ? { ...form, name: fullName, setupSecret }
        : registrationMode && authRole === 'COMPLAINT_OFFICER'
          ? { ...form, name: fullName, ...officerForm }
          : registrationMode
            ? { ...form, name: fullName }
            : { email: form.email, password: form.password, role: authRole };
      const response = await fetch(`${API}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Unable to continue.');
      if (!registrationMode && clientRole(data.user?.role) !== authRole) {
        throw new Error(`This account is not registered as a ${roleName} account.`);
      }
      if (!data.token || !data.user) throw new Error('The server did not create an authenticated session.');
      localStorage.setItem('civiceye_token', data.token);
      const authenticatedUser = { ...data.user, role: clientRole(data.user?.role) };
      if (authenticatedUser.role !== authRole) {
        localStorage.removeItem('civiceye_token');
        throw new Error(`This account is not registered as a ${roleName} account.`);
      }
      localStorage.setItem('civiceye_user', JSON.stringify(authenticatedUser));
      setUser(authenticatedUser);
      setForm({ name: '', email: '', password: '' });
      setNameParts({ firstName: '', lastName: '' });
      setConfirmPassword('');
      setOfficerForm({ officerId: '', departmentId: '' });
      setSetupSecret('');
      navigate(dashboardPath(authenticatedUser.role), { replace: true });
      setSuccess(registrationMode ? 'Account created successfully.' : 'Welcome back.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  function signOut() {
    localStorage.removeItem('civiceye_token');
    localStorage.removeItem('civiceye_user');
    setForm({ name: '', email: '', password: '' });
    setNameParts({ firstName: '', lastName: '' });
    setConfirmPassword('');
    setOfficerForm({ officerId: '', departmentId: '' });
    setSetupSecret('');
    setError('');
    setSuccess('');
    setUser(null);
    navigate('/', { replace: true });
  }

  function renderDashboard(requiredRole) {
    if (authChecking) {
      return <main className="login-stage auth-checking" aria-live="polite">Checking your CivicEye session…</main>;
    }
    if (!user) return <Navigate to="/" replace />;

    const role = clientRole(user.role);
    if (!role) return <Navigate to="/" replace />;
    if (role !== requiredRole) return <Navigate to={dashboardPath(role)} replace />;

    if (role === 'CITIZEN') {
      return <CitizenDashboard
        user={user}
        onUserUpdate={updatedUser => {
          setUser({ ...updatedUser, role: clientRole(updatedUser.role) });
          localStorage.setItem('civiceye_user', JSON.stringify(updatedUser));
        }}
        onSignOut={signOut}
      />;
    }
    if (role === 'COMPLAINT_OFFICER') return <OfficerDashboard user={user} onSignOut={signOut} />;
    return <SuperAdminDashboard user={user} onSignOut={signOut} />;
  }

  const authPage = (
    <main className="login-stage">
      <section className="login-layer visible">
        <div className="login-story">
          <div className="auth-story-brand">
            <span className="auth-story-mark" aria-hidden="true"><Sparkles size={20} /></span>
            <Brand />
          </div>
          <div className="auth-story-copy">
            <p className="eyebrow">CIVICEYE COMMUNITY</p>
            <h1>{registrationMode ? 'Join CivicEye' : <>Welcome back<br /><em>to CivicEye.</em></>}</h1>
            <p>{registrationMode
              ? 'Join us to make your community safer and better.'
              : 'Connect citizens and local authorities through clear, accountable reporting.'}</p>
          </div>
          <motion.div
            className="feature-list auth-steps"
            initial={false}
            animate={{ opacity: 1 }}
            transition={{ staggerChildren: 0.12 }}
          >
            {[
              ['01', 'Register your identity', 'Create an account for your role.'],
              ['02', 'Configure your account', 'Add the details needed for your work.'],
              ['03', 'Finalize your profile', 'Sign in and get started with CivicEye.']
            ].map(([number, title, description], index) => (
              <motion.div
                className="auth-step"
                key={number}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.35, delay: reducedMotion ? 0 : index * 0.12 }}
              >
                <span className="auth-step-number">{number}</span>
                <span className="auth-step-copy"><b>{title}</b><small>{description}</small></span>
              </motion.div>
            ))}
          </motion.div>
        </div>

        <CivicPanel className="auth-card">
          <div className="auth-brand">
            <Brand small />
            <span className="status-dot">SYSTEM ONLINE</span>
          </div>
          {!registrationMode && !rolePage && <div className="auth-role-picker" role="group" aria-label="Choose your account type">
            {authRoles.map(({ id, label, description, Icon }) => (
              <button
                type="button"
                key={id}
                className={`auth-role-option auth-role-${id.toLowerCase().replaceAll('_', '-')} ${selectedAuthRole === id ? 'selected' : ''}`}
                aria-pressed={selectedAuthRole === id}
                onClick={() => {
                  setSelectedAuthRole(id);
                  setError('');
                  setSuccess('');
                }}
              >
                <span className="auth-role-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.8} /></span>
                <span className="auth-role-title">{label}</span>
                <span className="auth-role-description">{description}</span>
              </button>
            ))}
          </div>}
          <h2>{setupPage ? 'Set up ' : registrationMode ? 'Create ' : `${roleName} `}<span>{setupPage ? 'Super Admin' : registrationMode ? `${roleName} account` : 'login'}</span></h2>
          <p className="muted">
            {setupPage
              ? 'Create the first Super Admin account using your one-time setup secret.'
              : registrationMode && authRole === 'COMPLAINT_OFFICER'
                ? 'Create your Complaint Officer account and access your department workspace immediately.'
                : registrationMode
                  ? 'Create your Citizen account to report and track civic issues.'
                  : `Sign in to access your ${roleName.toLowerCase()} workspace.`}
          </p>
          {setupPage && setupAvailable !== true
            ? <p className={setupAvailable === false ? 'form-error' : 'muted'}>{setupAvailable === false ? error || 'First-time setup is unavailable or has already been completed.' : 'Checking first-time setup availability…'}</p>
            : !registrationMode && authRole === 'SUPER_ADMIN' && setupAvailable === true
              ? <div className="admin-setup-prompt" role="status">
                <p className="muted">No Super Admin account has been created yet. Complete the secure initial setup first; you will be signed in automatically when it succeeds.</p>
                <CivicButton
                  className="primary-btn"
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccess('');
                    navigate('/setup/admin');
                  }}
                >
                  START INITIAL SETUP
                  <ArrowRight size={16} />
                </CivicButton>
              </div>
            : <form onSubmit={submitAuth}>
            {(registrationMode || setupPage) && (
              <div className="auth-name-grid">
                <label>First name
                  <input
                    required
                    minLength="1"
                    autoComplete="given-name"
                    value={nameParts.firstName}
                    onChange={event => setNameParts({ ...nameParts, firstName: event.target.value })}
                    placeholder="First name"
                  />
                </label>
                <label>Last name
                  <input
                    required
                    minLength="1"
                    autoComplete="family-name"
                    value={nameParts.lastName}
                    onChange={event => setNameParts({ ...nameParts, lastName: event.target.value })}
                    placeholder="Last name"
                  />
                </label>
              </div>
            )}
            {registrationMode && authRole === 'COMPLAINT_OFFICER' && <>
              <label>Officer ID
                <input
                  required
                  minLength="3"
                  maxLength="32"
                  pattern="[A-Za-z0-9][A-Za-z0-9\-]{2,31}"
                  value={officerForm.officerId}
                  onChange={event => setOfficerForm({ ...officerForm, officerId: event.target.value })}
                  placeholder="For example, OFF-1042"
                />
              </label>
              <label>Department
                <select
                  required
                  disabled={registrationDepartmentsLoading || Boolean(registrationDepartmentsError) || !registrationDepartments.length}
                  value={officerForm.departmentId}
                  onChange={event => setOfficerForm({ ...officerForm, departmentId: event.target.value })}
                >
                  <option value="">
                    {registrationDepartmentsLoading
                      ? 'Loading departments…'
                      : registrationDepartmentsError
                        ? 'Departments unavailable'
                        : registrationDepartments.length
                          ? 'Select department'
                          : 'No departments available'}
                  </option>
                  {registrationDepartments.map(department => (
                    <option value={department._id} key={department._id}>{department.name}</option>
                  ))}
                </select>
                {registrationDepartmentsLoading && <small className="department-load-status" role="status">Loading active departments…</small>}
                {registrationDepartmentsError && <small className="form-error department-load-status" role="alert">Could not load departments: {registrationDepartmentsError}</small>}
                {!registrationDepartmentsLoading && !registrationDepartmentsError && !registrationDepartments.length
                  && <small className="department-load-status" role="status">No active departments are available. Contact a Super Admin.</small>}
              </label>
            </>}
            <label>Email address
              <div className="password-wrap">
                <input
                  required
                  type="email"
                  autoComplete="username"
                  value={form.email}
                  onChange={event => setForm({...form,email:event.target.value})}
                  placeholder="you@example.com"
                />
              </div>
            </label>
            <label>Password
              <div className="password-wrap">
                <input
                  required
                  minLength={setupPage ? '12' : '8'}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={registrationMode ? 'new-password' : 'current-password'}
                  value={form.password}
                  onChange={event => setForm({...form,password:event.target.value})}
                  placeholder={setupPage ? 'At least 12 characters' : 'Enter your password'}
                />
                <button
                  type="button"
                  className="eye-btn"
                  aria-label="Toggle password visibility"
                  onClick={() => setShowPassword(previous => !previous)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
            {registrationMode && <label>Confirm password
              <input
                required
                minLength={setupPage ? '12' : '8'}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={event => setConfirmPassword(event.target.value)}
                placeholder="Re-enter your password"
              />
            </label>}
            {setupPage && <label>One-time setup secret
              <input
                required
                type="password"
                autoComplete="off"
                value={setupSecret}
                onChange={event => setSetupSecret(event.target.value)}
                placeholder="Enter the secret configured by the system owner"
              />
            </label>}
            {error && <p className="form-error">{error}</p>}
            {success && <p className="form-success">{success}</p>}
            <CivicButton className="primary-btn" type="submit" disabled={loading || (setupPage && setupAvailable !== true)}>
              {loading ? 'PLEASE WAIT...' : setupPage ? 'CREATE SUPER ADMIN' : registrationMode ? authRole === 'COMPLAINT_OFFICER' ? 'CREATE OFFICER ACCOUNT' : 'CREATE CITIZEN ACCOUNT' : 'SIGN IN'}
              <ArrowRight size={16} />
            </CivicButton>
          </form>
          }
          {(registrationMode || authRole !== 'SUPER_ADMIN' || setupAvailable === true) && (
            <p className="switch-auth">
              {registrationMode
                ? 'Already have an account?'
                : authRole === 'SUPER_ADMIN'
                  ? 'First time setting up?'
                  : 'New to CivicEye?'}
              <button type="button" onClick={() => {
                setError('');
                setSuccess('');
                navigate(registrationMode
                  ? `/login/${roleSlug(authRole)}`
                  : authRole === 'SUPER_ADMIN'
                    ? '/setup/admin'
                    : `/register/${roleSlug(authRole)}`);
              }}>
                {registrationMode ? 'Sign in' : authRole === 'SUPER_ADMIN' ? 'Initial setup' : 'Create account'}
              </button>
              {setupPage && <button type="button" onClick={() => navigate('/login/admin')}>Super Admin login</button>}
            </p>
          )}
        </CivicPanel>
      </section>
    </main>
  );

  return (
    <>
      <GlobalVideoBackground />
      {authChecking
        ? <main className="login-stage auth-checking" aria-live="polite">Checking your CivicEye session…</main>
        : <Routes>
        <Route
          path="/"
          element={user
            ? <Navigate to={dashboardPath(clientRole(user.role))} replace />
            : authPage}
        />
        <Route path="/login/:role" element={user
          ? <Navigate to={dashboardPath(clientRole(user.role))} replace />
          : routeRole ? authPage : <Navigate to="/" replace />} />
        <Route path="/register/:role" element={user
          ? <Navigate to={dashboardPath(clientRole(user.role))} replace />
          : routeRole === 'CITIZEN' || routeRole === 'COMPLAINT_OFFICER'
            ? authPage
            : routeRole === 'SUPER_ADMIN'
              ? <Navigate to="/setup/admin" replace />
              : <Navigate to="/" replace />} />
        <Route path="/setup/admin" element={user
          ? <Navigate to={dashboardPath(clientRole(user.role))} replace />
          : authPage} />
        <Route path="/register" element={<Navigate to="/register/citizen" replace />} />
        <Route path="/citizen" element={renderDashboard('CITIZEN')} />
        <Route path="/officer" element={renderDashboard('COMPLAINT_OFFICER')} />
        <Route path="/admin" element={renderDashboard('SUPER_ADMIN')} />
        <Route path="*" element={<Navigate to={user ? dashboardPath(clientRole(user.role)) : '/'} replace />} />
      </Routes>}
    </>
  );
}

export default App;

function CitizenDashboard({user,onUserUpdate,onSignOut}) {
  const reducedMotion = useReducedMotion();
  const [section,setSection] = useState('Dashboard');
  const [showReport,setShowReport] = useState(false);
  const [selectedReportId,setSelectedReportId] = useState(null);
  const [reports,setReports] = useState([]);
  const [reportsLoading,setReportsLoading] = useState(true);
  const [reportError,setReportError] = useState('');
  const [reportNotice, setReportNotice] = useState('');
  const [feedbackDraft,setFeedbackDraft] = useState({ rating: '5', comment: '' });

  const [draft,setDraft] = useState({
    title:'',
    category:'Road Damage',
    subCategory:'',
    priority:'Normal',
    location:'',
    landmark:'',
    description:'',
    latitude:'',
    longitude:''
  });

  const [profile,setProfile] = useState({
    name:user.name || '',
    email:user.email || '',
    phone:user.phone || '',
    address:user.address || ''
  });

  const [profileLoading,setProfileLoading] = useState(true);
  const [savingProfile,setSavingProfile] = useState(false);
  const [profileMessage,setProfileMessage] = useState('');
  const [profileError,setProfileError] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [additionalFiles, setAdditionalFiles] = useState([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [gpsMessage, setGpsMessage] = useState('');

  useEffect(() => {
    const targets = document.querySelectorAll(
      '.citizen-app [data-reveal]:not([data-revealed="true"])'
    );

    if (!targets.length) return undefined;

    const revealAll = () => targets.forEach(target => {
      target.setAttribute('data-revealed', 'true');
    });

    if (
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      revealAll();
      return undefined;
    }

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.setAttribute('data-revealed', 'true');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });

    targets.forEach(target => observer.observe(target));
    return () => observer.disconnect();
  }, [section, reports.length, reportsLoading, profileLoading]);

  // Load the latest saved profile from MongoDB.
  useEffect(() => {
    let active = true;

    async function loadProfile() {
      const token = localStorage.getItem('civiceye_token');

      if (!token) {
        if (active) setProfileLoading(false);
        return;
      }

      try {
        const response = await fetch(`${API}/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load your profile.');
        }

        if (active && data.user) {
          setProfile({
            name:data.user.name || '',
            email:data.user.email || '',
            phone:data.user.phone || '',
            address:data.user.address || ''
          });

          onUserUpdate?.(data.user);
        }
      } catch (error) {
        if (active) setProfileError(error.message);
      } finally {
        if (active) setProfileLoading(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadComplaints() {
      const token = localStorage.getItem('civiceye_token');
      if (!token) {
        if (active) setReportsLoading(false);
        return;
      }

      try {
        const response = await fetch(`${API}/complaints`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to load complaints.');
        if (active) {
          setReports(data.complaints.map(toCitizenReport));
        }
      } catch (error) {
        if (active) setReportError(error.message);
      } finally {
        if (active) setReportsLoading(false);
      }
    }

    loadComplaints();
    return () => { active = false; };
  }, []);

  const updateProfileField = (e) => {
    const {name,value} = e.target;
    setProfile(previous => ({
      ...previous,
      [name]:value
    }));
    setProfileMessage('');
    setProfileError('');
  };

  // Save profile details to MongoDB.
  async function saveProfile(e) {
    e.preventDefault();

    setSavingProfile(true);
    setProfileMessage('');
    setProfileError('');

    try {
      const token = localStorage.getItem('civiceye_token');

      if (!token) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const response = await fetch(`${API}/auth/me`, {
        method:'PATCH',
        headers:{
          'Content-Type':'application/json',
          Authorization:`Bearer ${token}`
        },
        body:JSON.stringify({
          name:profile.name,
          email:profile.email,
          phone:profile.phone,
          address:profile.address
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to save your profile.');
      }

      setProfile({
        name:data.user.name || '',
        email:data.user.email || '',
        phone:data.user.phone || '',
        address:data.user.address || ''
      });

      onUserUpdate?.(data.user);

      setProfileMessage('Your profile has been saved successfully.');

    } catch (error) {
      setProfileError(error.message);
    } finally {
      setSavingProfile(false);
    }
  }

  const submitReport = async e => {
    e.preventDefault();
    setReportError('');
    setReportNotice('');

    const hasLatitude = draft.latitude.trim() !== '';
    const hasLongitude = draft.longitude.trim() !== '';
    if (hasLatitude !== hasLongitude) {
      setReportError('Enter both coordinates, or leave both blank.');
      return;
    }

    const coordinates = hasLatitude
      ? { latitude: Number(draft.latitude), longitude: Number(draft.longitude) }
      : null;
    if (
      coordinates &&
      (
        !Number.isFinite(coordinates.latitude) ||
        !Number.isFinite(coordinates.longitude) ||
        coordinates.latitude < -90 ||
        coordinates.latitude > 90 ||
        coordinates.longitude < -180 ||
        coordinates.longitude > 180
      )
    ) {
      setReportError('Enter a valid latitude and longitude.');
      return;
    }

    try {
      const body = new FormData();
      body.append('title', draft.title);
      body.append('category', draft.category);
      body.append('subCategory', draft.subCategory);
      body.append('priority', draft.priority);
      body.append('location', draft.location);
      body.append('landmark', draft.landmark);
      body.append('description', draft.description);
      body.append('coordinates', JSON.stringify(coordinates));
      body.append('captions', JSON.stringify(evidenceFiles.map(item => item.caption)));
      evidenceFiles.forEach(item => body.append('evidence', item.file));
      const data = await apiRequest('/complaints', { method: 'POST', body });

      const report = toCitizenReport(data.complaint);
      setReports(previous => [report, ...previous]);

      setDraft({
        title:'',
        category:'Road Damage',
        subCategory:'',
        priority:'Normal',
        location:'',
        landmark:'',
        description:'',
        latitude:'',
        longitude:''
      });
      setEvidenceFiles([]);
      setReportNotice(data.warning || 'Your complaint and evidence were submitted successfully.');
      setShowReport(false);
      setSection('My Complaints');
      setSelectedReportId(report.id);
    } catch (error) {
      setReportError(error.message);
    }
  };

  async function submitFeedback(event, report, decision) {
    event.preventDefault();
    setReportError('');

    try {
      const data = await apiRequest(`/complaints/${encodeURIComponent(report.recordId)}/feedback`, {
        method: 'PATCH',
        body: JSON.stringify({
          rating: Number(feedbackDraft.rating),
          comment: feedbackDraft.comment,
          decision
        })
      });

      const updatedReport = toCitizenReport(data.complaint);
      setReports(previous => previous.map(item => (
        item.id === report.id ? updatedReport : item
      )));
      setFeedbackDraft({ rating: '5', comment: '' });
    } catch (error) {
      setReportError(error.message);
    }
  }

  function useCurrentLocation() {
    setGpsMessage('');
    if (!navigator.geolocation) {
      setGpsMessage('Location services are unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        setDraft(previous => ({
          ...previous,
          latitude: String(position.coords.latitude),
          longitude: String(position.coords.longitude)
        }));
        setGpsMessage('GPS coordinates added. Confirm the location and nearby landmark before submitting.');
      },
      locationError => {
        setGpsMessage(locationError.code === locationError.PERMISSION_DENIED
          ? 'Location permission was denied. You can enter coordinates manually.'
          : 'Unable to get your location. You can enter coordinates manually.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  async function submitAdditionalEvidence(event, report) {
    event.preventDefault();
    setReportError('');
    if (!additionalFiles.length) {
      setReportError('Add at least one requested photo or video.');
      return;
    }
    try {
      const body = new FormData();
      body.append('captions', JSON.stringify(additionalFiles.map(item => item.caption)));
      additionalFiles.forEach(item => body.append('evidence', item.file));
      const data = await apiRequest(
        `/complaints/${encodeURIComponent(report.recordId)}/evidence`,
        { method: 'POST', body }
      );
      const updatedReport = toCitizenReport(data.complaint);
      setReports(previous => previous.map(item => item.id === report.id ? updatedReport : item));
      setAdditionalFiles([]);
      setReportError('');
    } catch (requestError) {
      setReportError(requestError.message);
    }
  }

  async function sendCitizenMessage(event, report) {
    event.preventDefault();
    setReportError('');
    try {
      const data = await apiRequest(
        `/complaints/${encodeURIComponent(report.recordId)}/messages`,
        { method: 'POST', body: JSON.stringify({ body: messageDraft }) }
      );
      setReports(previous => previous.map(item => item.id === report.id
        ? { ...item, messages: data.complaint.messages }
        : item));
      setMessageDraft('');
    } catch (requestError) {
      setReportError(requestError.message);
    }
  }

  const nav=[
    ['Dashboard',LayoutDashboard],
    ['Report an Issue',PlusCircle],
    ['My Complaints',ClipboardList],
    ['My Profile',UserCircle]
  ];

  const statusClass=s=>String(normalizeComplaintStatus(s) || s).toLowerCase().replaceAll('_','-');

  return <div className="citizen-app">
    <section className="dash-visual-panel" aria-label="CivicEye community overview">
      <motion.div
        className="dash-visual-content"
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.5, ease: 'easeOut' }}
      >
        <Brand />
        <div className="dash-visual-copy">
          <span className="dash-visual-kicker">CIVICEYE / COMMUNITY PORTAL</span>
          <h2>Your city.<br /><span>Your voice.</span></h2>
          <p>Every report moves your neighborhood a little closer to the place it can be.</p>
        </div>
        <div className="dash-journey" aria-label="Your community action journey">
          <DashboardStep number="01" text="Report a local issue" active />
          <DashboardStep number="02" text="Follow its progress" />
          <DashboardStep number="03" text="Help close the loop" />
        </div>
        <div className="dash-visual-foot">
          <span>YOUR COMMUNITY, IN FOCUS</span>
          <span>{reports.length} {reports.length === 1 ? 'report' : 'reports'} submitted</span>
        </div>
      </motion.div>
    </section>

    <div className="dash-workspace">
    <aside className="dash-sidebar">
      <Brand/>
      <div className="dash-side-label">WORKSPACE</div>

      {nav.map(([label,Icon])=>
        <button
          key={label}
          className={`dash-nav ${section===label?'active':''}`}
          onClick={()=>label==='Report an Issue'?setShowReport(true):setSection(label)}
        >
          <Icon size={18}/>
          {label}
        </button>
      )}

      <div className="dash-help">
        <ShieldCheck/>
        <b>Your voice matters.</b>
        <span>Every report helps make our neighbourhood better.</span>
      </div>

      <button className="dash-signout" onClick={onSignOut}>
        <LogOut size={17}/> Sign out
      </button>
    </aside>

    <section className="dash-main">
      <header className="dash-header">
        <div>
          <span className="dash-breadcrumb">CIVICEYE / CITIZEN PORTAL</span>
          <h1>{section}</h1>
        </div>

        <div className="dash-user">
          <NotificationCenter onSelect={notification => {
            const report = reports.find(item => (
              item.databaseId === notification.complaint ||
              item.recordId === notification.complaint ||
              item.id === notification.complaint
            ));
            if (report) {
              setSection('My Complaints');
              setSelectedReportId(report.id);
            }
          }} onNewNotification={() => {
            apiRequest('/complaints')
              .then(data => setReports((data.complaints || []).map(toCitizenReport)))
              .catch(refreshError => setReportError(refreshError.message));
          }} />
          <div className="dash-avatar">
            {(user.name||'C').slice(0,1).toUpperCase()}
          </div>
          <div>
            <b>{user.name}</b>
            <small>Citizen account</small>
          </div>
        </div>
      </header>

      {section==='Dashboard' && <>
        <CivicPanel className="dash-welcome" data-reveal>
          <div>
            <span className="eyebrow">YOUR COMMUNITY. YOUR VOICE.</span>
            <h2>Good to see you, {(user.name||'Citizen').split(' ')[0]}.</h2>
            <p>Small actions create meaningful change. What would you like to do today?</p>
          </div>
          <CivicButton className="dash-primary" onClick={()=>setShowReport(true)}>
            <PlusCircle size={18}/> Report an issue
          </CivicButton>
        </CivicPanel>

          {reportError && <p className="form-error dashboard-feedback">{reportError}</p>}
          {reportsLoading && <p className="dashboard-feedback">Loading saved complaints...</p>}

        <div className="dash-stats" data-reveal>
          <CivicPanel as="div">
            <span>Total reports</span>
            <b>{reports.length}</b>
            <small><ClipboardList/> Issues submitted by you</small>
          </CivicPanel>
          <CivicPanel as="div">
            <span>In progress</span>
            <b>{reports.filter(r=>r.status==='IN_PROGRESS').length}</b>
            <small><Clock3/> Being reviewed or handled</small>
          </CivicPanel>
          <CivicPanel as="div">
            <span>Resolved</span>
            <b>{reports.filter(r=>r.status==='RESOLVED').length}</b>
            <small><CheckCircle2/> Community improvements</small>
          </CivicPanel>
        </div>

        <div className="dash-section-head" data-reveal>
          <div>
            <h3>Recent complaints</h3>
            <p>Track updates on the issues you reported.</p>
          </div>
          <button onClick={()=>setSection('My Complaints')}>
            View all <ArrowRight size={15}/>
          </button>
        </div>

        <CivicPanel className="dash-table" data-reveal>
          {reports.slice(0,4).map(r=>
            <div className="dash-issue" key={r.id}>
              <div className="issue-icon"><MapPin size={18}/></div>
              <div className="issue-info">
                <b>{r.title}</b>
                <span>{r.id} · {r.area}</span>
              </div>
              <span className={`issue-status ${statusClass(r.status)}`}>{complaintStatusLabel(r.status)}</span>
              <small>{r.date}</small>
            </div>
          )}
        </CivicPanel>

        <div className="dash-tip" data-reveal>
          <ImagePlus size={19}/>
          <div>
            <b>Help us locate the issue accurately</b>
            <span>Add a nearby landmark and clear photos or videos when submitting a civic complaint.</span>
          </div>
        </div>
      </>}

      {section==='My Complaints' && <>
        {reportNotice && <p className="form-success dashboard-feedback" role="status">{reportNotice}</p>}
        <div className="dash-section-head" data-reveal>
          <div>
            <h3>Your submitted reports</h3>
            <p>Updates and current status of your complaints.</p>
          </div>
          <CivicButton className="dash-primary" onClick={()=>setShowReport(true)}>
            <PlusCircle size={17}/> New report
          </CivicButton>
        </div>

        <CivicPanel className="dash-table" data-reveal>
          {reports.map(r=>
            <div className="dash-issue-group" key={r.id}>
              <div className="dash-issue">
                <div className="issue-icon"><MapPin size={18}/></div>
                <div className="issue-info">
                  <b>{r.title}</b>
                  <span>{r.id} · {r.area}</span>
                </div>
                <span className={`issue-status ${statusClass(r.status)}`}>{complaintStatusLabel(r.status)}</span>
                <small>{r.date}</small>
                <CivicButton
                  variant="secondary"
                  type="button"
                  className="issue-history-toggle"
                  aria-expanded={selectedReportId === r.id}
                  onClick={() => setSelectedReportId(current => current === r.id ? null : r.id)}
                >
                  {selectedReportId === r.id ? 'Hide history' : 'History'}
                </CivicButton>
              </div>
              {selectedReportId === r.id && <div className="issue-history">
                <div className="issue-history-heading">
                  <strong>Status history</strong>
                  <span>{r.id} · {r.category} · {r.priority} priority</span>
                </div>
                <ol className="issue-timeline">
                  {r.history.map((entry, index) => (
                    <li key={`${entry.status}-${entry.changedAt || index}`}>
                      <span className="timeline-dot" />
                      <div>
                        <strong>{entry.previousStatus ? `${complaintStatusLabel(entry.previousStatus)} → ` : ''}{complaintStatusLabel(entry.status)}</strong>
                        {entry.note && <p>{entry.note}</p>}
                        <time>
                          {entry.changedAt
                            ? new Date(entry.changedAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short'
                            })
                            : 'Time unavailable'}
                        </time>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="issue-evidence-block">
                  <strong>Submitted evidence</strong>
                  <EvidenceGallery complaintId={r.recordId} evidence={r.evidence} />
                </div>
                {r.evidenceRequests.filter(request => request.status === 'pending').map(request => (
                  <form
                    className="requested-evidence-form"
                    key={request._id}
                    onSubmit={event => submitAdditionalEvidence(event, r)}
                  >
                    <strong>Additional information requested</strong>
                    <p>{request.reason}</p>
                    <EvidencePicker files={additionalFiles} onChange={setAdditionalFiles} />
                    <CivicButton className="dash-primary" type="submit">
                      Send requested evidence <ArrowRight size={15} />
                    </CivicButton>
                  </form>
                ))}
                <div className="complaint-messages">
                  <strong>Messages</strong>
                  {r.messages.map((message, index) => (
                    <div className="complaint-message" key={message._id || `${message.role}-${index}`}>
                      <span>{message.role === 'CITIZEN' ? 'You' : message.role === 'SUPER_ADMIN' ? 'CivicEye Admin' : 'Complaint Officer'}</span>
                      <p>{message.body}</p>
                      <time>{message.createdAt ? new Date(message.createdAt).toLocaleString('en-IN') : ''}</time>
                    </div>
                  ))}
                  <form onSubmit={event => sendCitizenMessage(event, r)}>
                    <label className="sr-only" htmlFor={`message-${r.id}`}>Send a message about this complaint</label>
                    <textarea
                      id={`message-${r.id}`}
                      value={selectedReportId === r.id ? messageDraft : ''}
                      maxLength="2000"
                      placeholder="Ask a question or share an update"
                      rows="2"
                      onChange={event => setMessageDraft(event.target.value)}
                    />
                    <CivicButton variant="secondary" type="submit" disabled={!messageDraft.trim()}>
                      Send message <MessageCircle size={15} />
                    </CivicButton>
                  </form>
                </div>
                {r.status === 'RESOLVED' && <form
                  className="complaint-feedback"
                  onSubmit={event => submitFeedback(event, r, 'close')}
                >
                  <label>
                    Resolution rating
                    <select
                      value={feedbackDraft.rating}
                      onChange={event => setFeedbackDraft(previous => ({
                        ...previous,
                        rating: event.target.value
                      }))}
                    >
                      <option value="5">5 — Excellent</option>
                      <option value="4">4 — Good</option>
                      <option value="3">3 — Okay</option>
                      <option value="2">2 — Needs work</option>
                      <option value="1">1 — Not resolved</option>
                    </select>
                  </label>
                  <label>
                    Feedback
                    <textarea
                      value={feedbackDraft.comment}
                      maxLength="1000"
                      onChange={event => setFeedbackDraft(previous => ({
                        ...previous,
                        comment: event.target.value
                      }))}
                      placeholder="Share a note about the resolution (optional)"
                      rows="2"
                    />
                  </label>
                  <div className="feedback-actions">
                    <CivicButton className="dash-primary" type="submit">Confirm resolution</CivicButton>
                    <CivicButton
                      variant="secondary"
                      className="feedback-reopen"
                      type="button"
                      onClick={event => submitFeedback(event, r, 'reopen')}
                    >
                      Request reopen
                    </CivicButton>
                  </div>
                  {reportError && <p className="form-error">{reportError}</p>}
                </form>}
              </div>}
            </div>
          )}
        </CivicPanel>
      </>}

      {section==='My Profile' && <CivicPanel className="dash-profile profile-editor" data-reveal>
        <div className="profile-heading">
          <div className="dash-avatar large">
            {(profile.name||'C').slice(0,1).toUpperCase()}
          </div>
          <div>
            <span className="eyebrow">ACCOUNT SETTINGS</span>
            <h2>Edit your profile</h2>
            <p>Update your personal information.</p>
          </div>
        </div>

        {profileLoading ? (
          <p className="profile-feedback">Loading your saved profile...</p>
        ) : (
          <form className="profile-form" onSubmit={saveProfile}>
            <label>
              Full name
              <input
                name="name"
                value={profile.name}
                onChange={updateProfileField}
                placeholder="Enter your full name"
                minLength="2"
                maxLength="80"
                required
              />
            </label>

            <label>
              Email address
              <input
                name="email"
                type="email"
                value={profile.email}
                onChange={updateProfileField}
                placeholder="Enter your email"
                required
              />
            </label>

            <label>
              Phone number
              <input
                name="phone"
                type="tel"
                value={profile.phone}
                onChange={updateProfileField}
                placeholder="Enter your phone number"
                maxLength="20"
              />
            </label>

            <label className="profile-address">
              Address
              <textarea
                name="address"
                value={profile.address}
                onChange={updateProfileField}
                placeholder="Enter your address"
                rows="3"
                maxLength="240"
              />
            </label>

            {profileError && (
              <p className="form-error">{profileError}</p>
            )}

            {profileMessage && (
              <p className="form-success">{profileMessage}</p>
            )}

            <CivicButton
              className="dash-primary profile-save"
              type="submit"
              disabled={savingProfile}
            >
              {savingProfile ? 'Saving...' : 'Save Changes'}
              <CheckCircle2 size={17}/>
            </CivicButton>
          </form>
        )}

        <span className="profile-role">CITIZEN ACCOUNT</span>
        <p className="profile-note">
          Your profile information is securely saved to your CivicEye account.
        </p>
      </CivicPanel>}
    </section>
    </div>

    {showReport && <div className="report-modal-backdrop" onClick={()=>setShowReport(false)}>
      <CivicPanel
        as="form"
        className="report-modal"
        onSubmit={submitReport}
        onClick={e=>e.stopPropagation()}
      >
        <button type="button" className="modal-close" onClick={()=>setShowReport(false)}>×</button>
        <span className="eyebrow">MAKE YOUR COMMUNITY BETTER</span>
        <h2>Report a civic issue</h2>
        <p>Share the details so the responsible department can take action.</p>
        <section className="report-evidence-intro">
          <h3>Help us locate the issue accurately</h3>
          <p>Add a nearby landmark and clear photos or videos when submitting a civic complaint.</p>
        </section>

        <label>
          Issue title
          <input required value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} placeholder="e.g. Large pothole near school"/>
        </label>

        <label>
          Category
          <select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>
            <option>Road Damage</option>
            <option>Garbage and Sanitation</option>
            <option>Water Supply</option>
            <option>Electricity</option>
            <option>Drainage and Sewage</option>
            <option>Streetlights</option>
            <option>Public Safety</option>
            <option>Traffic and Transport</option>
            <option>Parks and Public Spaces</option>
            <option>Other civic issues</option>
          </select>
        </label>

        <label>
          Subcategory (optional)
          <input
            value={draft.subCategory}
            maxLength="80"
            onChange={e=>setDraft({...draft,subCategory:e.target.value})}
            placeholder="e.g. Pothole, overflowing bin"
          />
        </label>

        <label>
          Priority
          <select value={draft.priority} onChange={e=>setDraft({...draft,priority:e.target.value})}>
            <option>Low</option>
            <option>Normal</option>
            <option>High</option>
            <option>Urgent</option>
          </select>
        </label>

        <label>
          Location
          <input required maxLength="240" value={draft.location} onChange={e=>setDraft({...draft,location:e.target.value})} placeholder="Street, neighbourhood or public place"/>
        </label>

        <label>
          Nearby landmark (optional)
          <input maxLength="240" value={draft.landmark} onChange={e=>setDraft({...draft,landmark:e.target.value})} placeholder="Near a school, park or intersection"/>
        </label>

        <div className="report-coordinate-grid">
          <label>
            Latitude (optional)
            <input
              type="number"
              step="any"
              min="-90"
              max="90"
              value={draft.latitude}
              onChange={e=>setDraft({...draft,latitude:e.target.value})}
              placeholder="12.9716"
            />
          </label>
          <label>
            Longitude (optional)
            <input
              type="number"
              step="any"
              min="-180"
              max="180"
              value={draft.longitude}
              onChange={e=>setDraft({...draft,longitude:e.target.value})}
              placeholder="77.5946"
            />
          </label>
        </div>
        <button type="button" className="gps-location-button" onClick={useCurrentLocation}>
          <MapPin size={16} /> Use my current GPS location
        </button>
        {gpsMessage && <p className="gps-feedback" role="status">{gpsMessage}</p>}

        <div className="report-evidence-field">
          <span>Photos and short videos (optional)</span>
          <EvidencePicker files={evidenceFiles} onChange={setEvidenceFiles} />
        </div>

        <label>
          Description
          <textarea
            required
            minLength="10"
            maxLength="2000"
            value={draft.description}
            onChange={e=>setDraft({...draft,description:e.target.value})}
            placeholder="Describe the issue and how it affects your community"
            rows="3"
          />
        </label>

        <CivicButton className="dash-primary" type="submit">
          Submit report <ArrowRight size={16}/>
        </CivicButton>
        {reportError && <p className="form-error">{reportError}</p>}
        <small className="demo-note">This complaint is securely saved to your MongoDB account.</small>
      </CivicPanel>
    </div>}
  </div>;
}

function PortalShell({ title, roleLabel, user, nav, activeTab, onNavigate, onSignOut, onNotification, onNewNotification, children }) {
  return (
    <div className="portal-app">
      <aside className="portal-sidebar">
        <Brand />
        <span className="portal-role">{roleLabel}</span>
        <nav aria-label={`${roleLabel} navigation`}>
          {nav.map(([label, Icon]) => (
            <button
              type="button"
              key={label}
              className={activeTab === label ? 'active' : ''}
              onClick={() => onNavigate(label)}
            >
              <Icon size={17} /> {label}
            </button>
          ))}
        </nav>
        <button type="button" className="portal-signout" onClick={onSignOut}>
          <LogOut size={17} /> Sign out
        </button>
      </aside>
      <main className="portal-main">
        <header className="portal-header">
          <div>
            <span className="dash-breadcrumb">CIVICEYE / {roleLabel.toUpperCase()}</span>
            <h1>{title}</h1>
          </div>
          <div className="portal-user">
            <NotificationCenter onSelect={onNotification} onNewNotification={onNewNotification} />
            <span className="dash-avatar">{(user.name || 'C').slice(0, 1).toUpperCase()}</span>
            <div><b>{user.name}</b><small>{roleLabel}</small></div>
          </div>
        </header>
        <div className="portal-content">{children}</div>
      </main>
    </div>
  );
}

function PortalStat({ label, value, detail, Icon }) {
  return (
    <CivicPanel as="article" className="portal-stat">
      <div className="portal-stat-label"><span>{label}</span>{Icon && <Icon size={17} />}</div>
      <b>{value ?? '—'}</b>
      {detail && <small>{detail}</small>}
    </CivicPanel>
  );
}

function OfficerDashboard({ user, onSignOut }) {
  const [activeTab, setActiveTab] = useState('Overview');
  const [summary, setSummary] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [complaintPagination, setComplaintPagination] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [reviewReason, setReviewReason] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('IN_PROGRESS');
  const [statusNote, setStatusNote] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [messageDraft, setMessageDraft] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refreshData() {
    const [summaryData, complaintData, departmentData] = await Promise.all([
      apiRequest('/officer/summary'),
      apiRequest('/officer/complaints'),
      apiRequest('/officer/departments')
    ]);
    setSummary(summaryData);
    setComplaints(complaintData.complaints || []);
    setDepartments(departmentData.departments || []);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest('/officer/summary'),
      apiRequest('/officer/complaints'),
      apiRequest('/officer/departments')
    ]).then(([summaryData, complaintData, departmentData]) => {
      if (!active) return;
      setSummary(summaryData);
      setComplaints(complaintData.complaints || []);
      setDepartments(departmentData.departments || []);
    }).catch(loadError => {
      if (active) setError(loadError.message);
    });
    return () => { active = false; };
  }, []);

  const selectedComplaint = complaints.find(item => (
    item.complaintId === selectedId || item._id === selectedId
  ));
  const selectedStatus = normalizeComplaintStatus(selectedComplaint?.status);
  useEffect(() => {
    setStatus(selectedStatus === 'IN_PROGRESS' ? 'RESOLVED' : 'IN_PROGRESS');
  }, [selectedId, selectedStatus]);
  const filteredComplaints = complaints.filter(complaint => {
    const matchesText = !search || [
      complaint.complaintId, complaint.title, complaint.location, complaint.category,
      complaint.user?.name, complaint.user?.email
    ].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()));
    return matchesText && (statusFilter === 'All' || normalizeComplaintStatus(complaint.status) === statusFilter);
  });

  async function runAction(action, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await refreshData();
      setNotice(successMessage);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  function reviewComplaint(decision) {
    const identifier = selectedComplaint?.complaintId;
    if (!identifier) return;
    runAction(async () => {
      await apiRequest(`/officer/complaints/${encodeURIComponent(identifier)}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reason: reviewReason })
      });
      setReviewReason('');
    }, decision === 'accept' ? 'Complaint accepted.' : decision === 'reject' ? 'Complaint rejected.' : 'Evidence requested from the citizen.');
  }

  function assignComplaint(event) {
    event.preventDefault();
    if (!selectedComplaint) return;
    runAction(() => apiRequest(`/officer/complaints/${encodeURIComponent(selectedComplaint.complaintId)}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ departmentId })
    }), 'Complaint assigned to the department.');
  }

  function updateComplaintStatus(event) {
    event.preventDefault();
    if (!selectedComplaint) return;
    runAction(() => apiRequest(`/officer/complaints/${encodeURIComponent(selectedComplaint.complaintId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note: statusNote })
    }), `Complaint updated to ${status}.`);
  }

  function addOfficerNote(event) {
    event.preventDefault();
    if (!selectedComplaint) return;
    runAction(async () => {
      await apiRequest(`/officer/complaints/${encodeURIComponent(selectedComplaint.complaintId)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ body: noteDraft })
      });
      setNoteDraft('');
    }, 'Internal note saved.');
  }

  function sendOfficerMessage(event) {
    event.preventDefault();
    if (!selectedComplaint) return;
    runAction(async () => {
      await apiRequest(`/officer/complaints/${encodeURIComponent(selectedComplaint.complaintId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: messageDraft })
      });
      setMessageDraft('');
    }, 'Message sent to the citizen.');
  }

  function submitResolutionEvidence(event) {
    event.preventDefault();
    if (!selectedComplaint || !evidenceFiles.length) return;
    const body = new FormData();
    body.append('captions', JSON.stringify(evidenceFiles.map(item => item.caption)));
    evidenceFiles.forEach(item => body.append('evidence', item.file));
    runAction(async () => {
      await apiRequest(`/officer/complaints/${encodeURIComponent(selectedComplaint.complaintId)}/evidence`, {
        method: 'POST',
        body
      });
      setEvidenceFiles([]);
    }, 'Resolution evidence uploaded.');
  }

  const nav = [
    ['Overview', LayoutDashboard],
    ['Complaint queue', ClipboardList],
    ['Notifications', Bell]
  ];
  const statuses = ['All', 'SUBMITTED', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

  return (
    <PortalShell
      title={activeTab}
      roleLabel="Complaint Officer"
      user={user}
      nav={nav}
      activeTab={activeTab}
      onNavigate={setActiveTab}
      onSignOut={onSignOut}
      onNotification={notification => {
        const found = complaints.find(item => (
          item._id === notification.complaint || item.complaintId === notification.complaint
        ));
        if (found) {
          setSelectedId(found.complaintId || found._id);
          setActiveTab('Complaint queue');
        }
      }}
      onNewNotification={notification => {
        if (notification.type === 'complaint-submitted' || notification.type === 'complaint-updated') {
          refreshData().catch(refreshError => setError(refreshError.message));
        }
      }}
    >
      {error && <p className="portal-feedback form-error" role="alert">{error}</p>}
      {notice && <p className="portal-feedback form-success" role="status">{notice}</p>}
      {activeTab === 'Overview' && <>
        <div className="portal-stats">
          <PortalStat label="Awaiting review" value={summary?.pendingReview} detail="New citizen submissions" Icon={ClipboardList} />
          <PortalStat label="Assigned to you" value={summary?.assignedComplaints} detail="Accepted and active" Icon={Building2} />
          <PortalStat label="Overdue" value={summary?.overdue} detail="Requires follow-up" Icon={Clock3} />
        </div>
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>New complaints</h2><p>Review and route incoming citizen reports.</p></div>
            <CivicButton variant="secondary" onClick={() => setActiveTab('Complaint queue')}>Open queue <ArrowRight size={15} /></CivicButton>
          </div>
          <ComplaintList complaints={complaints.filter(item => ['PENDING_REVIEW', 'SUBMITTED'].includes(normalizeComplaintStatus(item.status))).slice(0, 5)} selectedId={selectedId} onSelect={item => { setSelectedId(item.complaintId || item._id); setActiveTab('Complaint queue'); }} />
        </section>
      </>}
      {activeTab === 'Notifications' && (
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>Officer alerts</h2><p>Use the notification bell for the saved, real-time notification history.</p></div></div>
          <p>Click the bell in the header to view and mark alerts as read. New complaint alerts include the complaint ID and category.</p>
        </section>
      )}
      {activeTab === 'Complaint queue' && <>
        <div className="portal-toolbar">
          <label><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search ID, title or location" /></label>
          <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} aria-label="Filter by status">
            {statuses.map(value => <option key={value} value={value}>{value === 'All' ? value : complaintStatusLabel(value)}</option>)}
          </select>
        </div>
        <div className="portal-queue-layout">
          <ComplaintList complaints={filteredComplaints} selectedId={selectedId} onSelect={item => setSelectedId(item.complaintId || item._id)} />
          {selectedComplaint
            ? <OfficerComplaintDetails
                complaint={selectedComplaint}
                departments={departments}
                busy={busy}
                reviewReason={reviewReason}
                setReviewReason={setReviewReason}
                departmentId={departmentId || selectedComplaint.assignedDepartment?._id || ''}
                setDepartmentId={setDepartmentId}
                status={status}
                setStatus={setStatus}
                statusNote={statusNote}
                setStatusNote={setStatusNote}
                noteDraft={noteDraft}
                setNoteDraft={setNoteDraft}
                messageDraft={messageDraft}
                setMessageDraft={setMessageDraft}
                evidenceFiles={evidenceFiles}
                setEvidenceFiles={setEvidenceFiles}
                onReview={reviewComplaint}
                onAssign={assignComplaint}
                onStatus={updateComplaintStatus}
                onNote={addOfficerNote}
                onMessage={sendOfficerMessage}
                onEvidence={submitResolutionEvidence}
              />
            : <CivicPanel className="portal-empty-detail"><p>Select a complaint to review its details and evidence.</p></CivicPanel>}
        </div>
      </>}
    </PortalShell>
  );
}

function ComplaintList({ complaints, selectedId, onSelect }) {
  if (!complaints.length) return <CivicPanel className="portal-empty"><p>No complaints match this view.</p></CivicPanel>;
  return (
    <div className="portal-complaint-list">
      {complaints.map(complaint => (
        <button
          type="button"
          key={complaint._id}
          className={`portal-complaint-row ${(selectedId === complaint._id || selectedId === complaint.complaintId) ? 'selected' : ''}`}
          onClick={() => onSelect(complaint)}
        >
          <span><b>{complaint.title}</b><small>{complaint.complaintId} · {complaint.category}</small></span>
          <small>{complaint.location}</small>
          <span className={`portal-status ${normalizeComplaintStatus(complaint.status)?.toLowerCase().replaceAll('_', '-')}`}>{complaintStatusLabel(complaint.status)}</span>
        </button>
      ))}
    </div>
  );
}

function OfficerComplaintDetails(props) {
  const { complaint, departments, busy, reviewReason, setReviewReason, departmentId, setDepartmentId,
    status, setStatus, statusNote, setStatusNote, noteDraft, setNoteDraft, messageDraft, setMessageDraft,
    evidenceFiles, setEvidenceFiles, onReview, onAssign, onStatus, onNote, onMessage, onEvidence } = props;
  const currentStatus = normalizeComplaintStatus(complaint.status);
  const awaitingReview = ['PENDING_REVIEW', 'SUBMITTED'].includes(currentStatus);
  const canAssign = ['ACCEPTED', 'ASSIGNED'].includes(currentStatus);
  const progressStatuses = currentStatus === 'ASSIGNED' ? ['IN_PROGRESS'] : ['RESOLVED'];

  return (
    <CivicPanel className="portal-complaint-detail">
      <div className="portal-detail-title">
        <div><span className="eyebrow">{complaint.complaintId}</span><h2>{complaint.title}</h2></div>
        <span className="portal-status">{complaintStatusLabel(complaint.status)}</span>
      </div>
      <div className="portal-detail-facts">
        <span><b>Category</b>{complaint.category}</span>
        <span><b>Priority</b>{complaint.priority}</span>
        <span><b>Location</b>{complaint.location}</span>
        <span><b>Landmark</b>{complaint.landmark || 'Not provided'}</span>
        <span><b>Submitted</b>{new Date(complaint.createdAt).toLocaleString()}</span>
        <span><b>Citizen</b>{complaint.user?.name || 'Citizen'}</span>
      </div>
      <p className="portal-description">{complaint.description}</p>
      {complaint.coordinates?.latitude !== undefined && (
        <a
          className="portal-map-link"
          href={`https://www.openstreetmap.org/?mlat=${complaint.coordinates.latitude}&mlon=${complaint.coordinates.longitude}#map=17/${complaint.coordinates.latitude}/${complaint.coordinates.longitude}`}
          target="_blank"
          rel="noreferrer"
        >
          <MapPin size={15} /> View location on OpenStreetMap
        </a>
      )}
      <EvidenceGallery complaintId={complaint.complaintId || complaint._id} evidence={complaint.evidence || []} />
      {awaitingReview && <div className="portal-action-block">
        <h3>Review decision</h3>
        <textarea value={reviewReason} maxLength="500" rows="2" onChange={event => setReviewReason(event.target.value)} placeholder="Reason (required for rejection or evidence request)" />
        <div className="portal-action-row">
          <CivicButton className="dash-primary" disabled={busy} onClick={() => onReview('accept')}>Accept</CivicButton>
          <CivicButton variant="secondary" disabled={busy || reviewReason.trim().length < 3} onClick={() => onReview('request-info')}>Request information</CivicButton>
          <CivicButton variant="secondary" disabled={busy || reviewReason.trim().length < 3} onClick={() => onReview('reject')}>Reject</CivicButton>
        </div>
      </div>}
      {canAssign && <form className="portal-action-block" onSubmit={onAssign}>
        <h3>Assign department</h3>
        <select required value={departmentId} onChange={event => setDepartmentId(event.target.value)}>
          <option value="">Select a department</option>
          {departments.map(department => <option key={department._id} value={department._id}>{department.name}</option>)}
        </select>
        <CivicButton className="dash-primary" disabled={busy || !departmentId}>Assign</CivicButton>
      </form>}
      {['ASSIGNED', 'IN_PROGRESS'].includes(currentStatus) && <form className="portal-action-block" onSubmit={onStatus}>
        <h3>Progress update</h3>
        <select value={status} onChange={event => setStatus(event.target.value)}>
          {progressStatuses.map(value => <option key={value} value={value}>{complaintStatusLabel(value)}</option>)}
        </select>
        <textarea value={statusNote} maxLength="1000" rows="2" onChange={event => setStatusNote(event.target.value)} placeholder={status === 'RESOLVED' ? 'Resolution details (required)' : 'Progress note (optional)'} />
        <CivicButton className="dash-primary" disabled={busy || (status === 'RESOLVED' && statusNote.trim().length < 5)}>Update status</CivicButton>
      </form>}
      {complaint.internalNotes?.length > 0 && <div className="portal-action-block"><h3>Internal notes</h3>
        {complaint.internalNotes.map((note, index) => <p className="portal-note" key={note._id || index}>{note.body}<small>{new Date(note.createdAt).toLocaleString()}</small></p>)}
      </div>}
      <form className="portal-action-block" onSubmit={onNote}>
        <h3>Add internal note</h3>
        <textarea value={noteDraft} maxLength="2000" rows="2" onChange={event => setNoteDraft(event.target.value)} placeholder="Visible only to authorised staff" />
        <CivicButton variant="secondary" disabled={busy || !noteDraft.trim()}>Save note</CivicButton>
      </form>
      {complaint.messages?.length > 0 && <div className="portal-action-block"><h3>Conversation</h3>
        {complaint.messages.map((message, index) => <p className="portal-note" key={message._id || index}>{message.body}<small>{message.role} · {new Date(message.createdAt).toLocaleString()}</small></p>)}
      </div>}
      <form className="portal-action-block" onSubmit={onMessage}>
        <h3>Message citizen</h3>
        <textarea value={messageDraft} maxLength="2000" rows="2" onChange={event => setMessageDraft(event.target.value)} placeholder="Send an update or question" />
        <CivicButton variant="secondary" disabled={busy || !messageDraft.trim()}>Send message</CivicButton>
      </form>
      <form className="portal-action-block" onSubmit={onEvidence}>
        <h3>Add resolution evidence</h3>
        <EvidencePicker files={evidenceFiles} onChange={setEvidenceFiles} disabled={busy} />
        <CivicButton variant="secondary" disabled={busy || !evidenceFiles.length}>Upload evidence</CivicButton>
      </form>
    </CivicPanel>
  );
}

function SuperAdminDashboard({ user, onSignOut }) {
  const [activeTab, setActiveTab] = useState('Platform');
  const [overview, setOverview] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [users, setUsers] = useState([]);
  const [userPagination, setUserPagination] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [systemHealth, setSystemHealth] = useState(null);
  const [citizenPreview, setCitizenPreview] = useState(null);
  const [officerPreview, setOfficerPreview] = useState(null);
  const [selectedComplaintId, setSelectedComplaintId] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [departmentForm, setDepartmentForm] = useState({ name: '', code: '', description: '' });
  const [officerForm, setOfficerForm] = useState({ name: '', email: '', departmentId: '', title: 'Complaint Officer' });
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadOverview() {
    const data = await apiRequest('/admin/overview');
    setOverview(data);
  }

  async function loadDepartments() {
    const data = await apiRequest('/admin/departments');
    setDepartments(data.departments || []);
  }

  async function loadComplaintList(page = 1) {
    const query = new URLSearchParams();
    query.set('page', String(page));
    if (search.trim()) query.set('search', search.trim());
    if (statusFilter) query.set('status', statusFilter);
    if (categoryFilter) query.set('category', categoryFilter);
    if (priorityFilter) query.set('priority', priorityFilter);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const data = await apiRequest(`/admin/complaints${suffix}`);
    setComplaints(data.complaints || []);
    setComplaintPagination(data.pagination || null);
  }

  async function loadUsers(page = 1) {
    const query = new URLSearchParams();
    query.set('page', String(page));
    if (search.trim()) query.set('search', search.trim());
    if (roleFilter) query.set('role', roleFilter);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const data = await apiRequest(`/admin/users${suffix}`);
    setUsers(data.users || []);
    setUserPagination(data.pagination || null);
  }

  async function loadTab(tab) {
    setError('');
    try {
      if (tab === 'Platform') await Promise.all([loadOverview(), loadDepartments()]);
      if (tab === 'Complaints') await Promise.all([loadComplaintList(), loadDepartments()]);
      if (tab === 'Departments') await loadDepartments();
      if (tab === 'Officers') {
        const [departmentData, officerData] = await Promise.all([
          apiRequest('/admin/departments'),
          apiRequest('/admin/officers')
        ]);
        setDepartments(departmentData.departments || []);
        setOfficers(officerData.officers || []);
      }
      if (tab === 'Users') await loadUsers();
      if (tab === 'Audit log') {
        const data = await apiRequest('/admin/audit-logs');
        setAuditLogs(data.logs || []);
      }
      if (tab === 'Technical') {
        setSystemHealth(await apiRequest('/admin/system-health'));
      }
      if (tab === 'Citizen preview') {
        const data = await apiRequest('/admin/preview/citizen');
        setCitizenPreview(data);
      }
      if (tab === 'Officer preview') {
        const data = await apiRequest('/admin/preview/officer');
        setOfficerPreview(data);
      }
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  useEffect(() => {
    loadTab('Platform');
  }, []);

  function navigate(tab) {
    setActiveTab(tab);
    setNotice('');
    loadTab(tab);
  }

  async function executeAdminAction(action, successMessage, refresh = () => loadTab(activeTab)) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await refresh();
      setNotice(successMessage);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  function createDepartment(event) {
    event.preventDefault();
    executeAdminAction(async () => {
      await apiRequest('/admin/departments', {
        method: 'POST',
        body: JSON.stringify(departmentForm)
      });
      setDepartmentForm({ name: '', code: '', description: '' });
    }, 'Department created.');
  }

  function setDepartmentActive(department) {
    executeAdminAction(() => apiRequest(`/admin/departments/${department._id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !department.isActive })
    }), `Department ${department.isActive ? 'deactivated' : 'activated'}.`);
  }

  function createOfficer(event) {
    event.preventDefault();
    executeAdminAction(async () => {
      const data = await apiRequest('/admin/officers', {
        method: 'POST',
        body: JSON.stringify(officerForm)
      });
      setTemporaryPassword(data.temporaryPassword);
      setOfficerForm(previous => ({ ...previous, name: '', email: '' }));
    }, 'Officer account created.');
  }

  function setUserActive(account) {
    executeAdminAction(() => apiRequest(`/admin/users/${account._id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !account.isActive })
    }), `Account ${account.isActive ? 'deactivated' : 'activated'}.`);
  }

  function updateAdminComplaint(event, complaint, nextStatus, reason) {
    event.preventDefault();
    executeAdminAction(() => apiRequest(`/admin/complaints/${encodeURIComponent(complaint.complaintId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason })
    }), 'Complaint workflow updated.');
  }

  function assignAdminComplaint(event, complaint, departmentId) {
    event.preventDefault();
    executeAdminAction(() => apiRequest(`/admin/complaints/${encodeURIComponent(complaint.complaintId)}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ departmentId })
    }), 'Complaint assigned to the department.');
  }

  const nav = [
    ['Platform', LayoutDashboard],
    ['Complaints', ClipboardList],
    ['Departments', Building2],
    ['Officers', ShieldCheck],
    ['Users', Users],
    ['Audit log', Clock3],
    ['Technical', Activity],
    ['Citizen preview', UserCircle],
    ['Officer preview', BriefcaseIcon]
  ];
  const selectedComplaint = complaints.find(item => (
    item._id === selectedComplaintId || item.complaintId === selectedComplaintId
  ));

  return (
    <PortalShell
      title={activeTab}
      roleLabel="Super Admin"
      user={user}
      nav={nav}
      activeTab={activeTab}
      onNavigate={navigate}
      onSignOut={onSignOut}
      onNotification={notification => {
        setSelectedComplaintId(notification.complaint || '');
        navigate('Complaints');
      }}
      onNewNotification={notification => {
        if (notification.type === 'complaint-submitted' || notification.type === 'complaint-updated') {
          loadOverview().catch(loadError => setError(loadError.message));
          if (activeTab === 'Complaints') {
            loadComplaintList().catch(loadError => setError(loadError.message));
          }
        }
      }}
    >
      {error && <p className="portal-feedback form-error" role="alert">{error}</p>}
      {notice && <p className="portal-feedback form-success" role="status">{notice}</p>}
      {activeTab === 'Platform' && <>
        <div className="portal-stats">
          <PortalStat label="Citizens" value={overview?.citizens} detail="Registered accounts" Icon={Users} />
          <PortalStat label="Complaints" value={overview?.totalComplaints} detail="All recorded reports" Icon={ClipboardList} />
          <PortalStat label="Pending review" value={overview?.pendingComplaints} detail="Awaiting action" Icon={Clock3} />
          <PortalStat label="Active investigations" value={overview?.activeInvestigations} detail="Assigned and in progress" Icon={Search} />
          <PortalStat label="Resolved" value={overview?.resolvedComplaints} detail="Completed reports" Icon={CheckCircle2} />
          <PortalStat label="Overdue" value={overview?.overdueComplaints} detail="Past their due date" Icon={AlertTriangle} />
          <PortalStat label="Departments" value={overview?.departments} detail="Active departments" Icon={Building2} />
          <PortalStat label="Officers" value={overview?.officers} detail="Registered accounts" Icon={ShieldCheck} />
        </div>
        <section className="portal-section"><div className="portal-section-heading"><div><h2>System workspace</h2><p>Review activity, manage access and inspect role-specific views.</p></div></div>
          <div className="portal-preview-actions">
            <CivicButton variant="secondary" onClick={() => navigate('Citizen preview')}>Preview citizen workspace</CivicButton>
            <CivicButton variant="secondary" onClick={() => navigate('Officer preview')}>Preview officer queue</CivicButton>
            <CivicButton className="dash-primary" onClick={() => navigate('Complaints')}>Manage complaints</CivicButton>
          </div>
        </section>
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>Department performance</h2><p>Assigned complaint totals and current outcomes by department.</p></div></div>
          <div className="portal-record-list">
            {(overview?.departmentStats || []).map(department => <div className="portal-record-row" key={department.code}>
              <div><b>{department.name}</b><small>{department.total} total · {department.pending} pending · {department.active} active · {department.resolved} resolved</small></div>
            </div>)}
            {!overview?.departmentStats?.length && <p className="muted">No department-assigned complaints yet.</p>}
          </div>
        </section>
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>Recent platform activity</h2><p>Latest account, department and complaint events.</p></div></div>
          <div className="portal-record-list">
            {(overview?.recentActivity || []).map(item => <div className="portal-record-row audit-row" key={item._id}>
              <div><b>{item.action}</b><small>{item.actor?.name || 'System'} · {item.resourceType} {item.resourceId}</small></div>
              <time>{new Date(item.createdAt).toLocaleString()}</time>
            </div>)}
            {!overview?.recentActivity?.length && <p className="muted">No platform activity has been recorded.</p>}
          </div>
        </section>
      </>}
      {activeTab === 'Complaints' && <>
        <form className="portal-toolbar portal-filter-form" onSubmit={event => { event.preventDefault(); loadComplaintList(1); }}>
          <label><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="ID, citizen, title or location" /></label>
          <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {['SUBMITTED', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map(value => <option key={value} value={value}>{complaintStatusLabel(value)}</option>)}
          </select>
          <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} aria-label="Filter by category">
            <option value="">All categories</option>
            {['Road Damage', 'Garbage and Sanitation', 'Water Supply', 'Electricity', 'Drainage and Sewage', 'Streetlights', 'Public Safety', 'Traffic and Transport', 'Parks and Public Spaces', 'Other civic issues'].map(value => <option key={value}>{value}</option>)}
          </select>
          <select value={priorityFilter} onChange={event => setPriorityFilter(event.target.value)} aria-label="Filter by priority">
            <option value="">All priorities</option>
            {['Low', 'Normal', 'High', 'Urgent'].map(value => <option key={value}>{value}</option>)}
          </select>
          <CivicButton className="dash-primary" type="submit">Search</CivicButton>
        </form>
        <div className="portal-queue-layout">
          <ComplaintList complaints={complaints} selectedId={selectedComplaintId} onSelect={item => setSelectedComplaintId(item.complaintId || item._id)} />
          {selectedComplaint
            ? <AdminComplaintDetails
                key={selectedComplaint._id}
                complaint={selectedComplaint}
                departments={departments}
                busy={busy}
                onSubmit={updateAdminComplaint}
                onAssign={assignAdminComplaint}
              />
            : <CivicPanel className="portal-empty-detail"><p>Select a complaint to inspect and manage its workflow.</p></CivicPanel>}
        </div>
        <div className="portal-preview-actions" aria-label="Complaint pages">
          <CivicButton variant="secondary" disabled={!complaintPagination || complaintPagination.page <= 1} onClick={() => loadComplaintList(complaintPagination.page - 1)}>Previous</CivicButton>
          <span className="muted">{complaintPagination ? `Page ${complaintPagination.page} · ${complaintPagination.total} complaints` : 'Loading complaints…'}</span>
          <CivicButton variant="secondary" disabled={!complaintPagination || complaintPagination.page * complaintPagination.limit >= complaintPagination.total} onClick={() => loadComplaintList(complaintPagination.page + 1)}>Next</CivicButton>
        </div>
      </>}
      {activeTab === 'Departments' && <>
        <section className="portal-section"><div className="portal-section-heading"><div><h2>Department management</h2><p>Create departments and enable or disable their assignment access.</p></div></div>
          <form className="portal-form-grid" onSubmit={createDepartment}>
            <label>Department name<input required minLength="2" maxLength="100" value={departmentForm.name} onChange={event => setDepartmentForm({ ...departmentForm, name: event.target.value })} /></label>
            <label>Code<input required pattern="[A-Za-z0-9\-]{2,16}" value={departmentForm.code} onChange={event => setDepartmentForm({ ...departmentForm, code: event.target.value })} placeholder="ROADS" /></label>
            <label className="portal-form-wide">Description<input maxLength="500" value={departmentForm.description} onChange={event => setDepartmentForm({ ...departmentForm, description: event.target.value })} /></label>
            <CivicButton className="dash-primary" type="submit" disabled={busy}>Create department</CivicButton>
          </form>
        </section>
        <div className="portal-record-list">
          {departments.map(department => <div className="portal-record-row" key={department._id}>
            <div><b>{department.name}</b><small>{department.code} · {department.description || 'No description'}<br />
              Assigned officers: {department.officers?.length
                ? department.officers.map(officer => officer.name).join(', ')
                : 'None'}
            </small></div>
            <span className={`portal-status ${department.isActive ? 'active' : ''}`}>{department.isActive ? 'Active' : 'Inactive'}</span>
            <CivicButton variant="secondary" disabled={busy} onClick={() => setDepartmentActive(department)}>{department.isActive ? 'Deactivate' : 'Activate'}</CivicButton>
          </div>)}
        </div>
      </>}
      {activeTab === 'Officers' && <>
        <section className="portal-section"><div className="portal-section-heading"><div><h2>Officer monitoring</h2><p>Registered officers, departments and recent activity.</p></div></div>
          <div className="portal-record-list">
            {officers.map(officer => <div className="portal-record-row" key={officer._id}>
              <div><b>{officer.user?.name || 'Officer'}</b><small>
                {officer.user?.email} · ID {officer.user?.officerId || 'Not set'} · {officer.department?.name || 'Department unavailable'}
                {officer.user?.lastLoginAt ? ` · Last login ${new Date(officer.user.lastLoginAt).toLocaleString()}` : ''}
                {` · Assigned ${officer.performance?.assigned || 0} · Pending ${officer.performance?.pending || 0} · Accepted ${officer.performance?.accepted || 0} · Rejected ${officer.performance?.rejected || 0} · Resolved ${officer.performance?.resolved || 0}`}
                {` · Avg response ${officer.performance?.averageResponseHours ?? '—'} hours`}
              </small></div>
              <span className={`portal-status ${officer.user?.isActive ? 'active' : ''}`}>{officer.user?.isActive ? 'Active' : 'Inactive'}</span>
            </div>)}
            {!officers.length && <p className="muted">No officers are registered.</p>}
          </div>
        </section>
        <section className="portal-section"><div className="portal-section-heading"><div><h2>Create complaint officer</h2><p>Provision an officer account for a selected active department.</p></div></div>
          <form className="portal-form-grid" onSubmit={createOfficer}>
            <label>Full name<input required minLength="2" maxLength="80" value={officerForm.name} onChange={event => setOfficerForm({ ...officerForm, name: event.target.value })} /></label>
            <label>Email<input required type="email" value={officerForm.email} onChange={event => setOfficerForm({ ...officerForm, email: event.target.value })} /></label>
            <label>Department<select required value={officerForm.departmentId} onChange={event => setOfficerForm({ ...officerForm, departmentId: event.target.value })}>
              <option value="">Select department</option>{departments.filter(item => item.isActive).map(item => <option value={item._id} key={item._id}>{item.name}</option>)}
            </select></label>
            <label>Position title<input maxLength="80" value={officerForm.title} onChange={event => setOfficerForm({ ...officerForm, title: event.target.value })} /></label>
            <CivicButton className="dash-primary" type="submit" disabled={busy}>Create officer account</CivicButton>
          </form>
          {temporaryPassword && <p className="temporary-password"><b>Temporary password — copy it now:</b><code>{temporaryPassword}</code><button type="button" onClick={() => setTemporaryPassword('')}>Dismiss</button></p>}
        </section>
      </>}
      {activeTab === 'Users' && <>
        <form className="portal-toolbar portal-filter-form" onSubmit={event => { event.preventDefault(); loadUsers(1); }}>
          <label><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name or email" /></label>
          <select value={roleFilter} onChange={event => setRoleFilter(event.target.value)} aria-label="Filter by role">
            <option value="">All roles</option>
            {['CITIZEN', 'COMPLAINT_OFFICER', 'SUPER_ADMIN'].map(value => <option key={value}>{value}</option>)}
          </select>
          <CivicButton className="dash-primary" type="submit">Search accounts</CivicButton>
        </form>
        <div className="portal-record-list">
          {users.map(account => <div className="portal-record-row" key={account._id}>
            <div><b>{account.name}</b><small>{account.email} · {account.role}{account.department?.name ? ` · ${account.department.name}` : ''}{account.officerId ? ` · ID ${account.officerId}` : ''}{account.lastLoginAt ? ` · Last login ${new Date(account.lastLoginAt).toLocaleString()}` : ''}</small></div>
            <span className={`portal-status ${account.isActive ? 'active' : ''}`}>{account.isActive ? 'Active' : 'Inactive'}</span>
            {account.role !== 'SUPER_ADMIN' && <CivicButton variant="secondary" disabled={busy} onClick={() => setUserActive(account)}>{account.isActive ? 'Deactivate' : 'Activate'}</CivicButton>}
          </div>)}
        </div>
        <div className="portal-preview-actions" aria-label="User pages">
          <CivicButton variant="secondary" disabled={!userPagination || userPagination.page <= 1} onClick={() => loadUsers(userPagination.page - 1)}>Previous</CivicButton>
          <span className="muted">{userPagination ? `Page ${userPagination.page} · ${userPagination.total} accounts` : 'Loading accounts…'}</span>
          <CivicButton variant="secondary" disabled={!userPagination || userPagination.page * userPagination.limit >= userPagination.total} onClick={() => loadUsers(userPagination.page + 1)}>Next</CivicButton>
        </div>
      </>}
      {activeTab === 'Audit log' && <div className="portal-record-list">
        {auditLogs.map(log => <div className="portal-record-row audit-row" key={log._id}>
          <div><b>{log.action}</b><small>{log.actor?.name || 'System'} · {log.actorRole} · {log.resourceType} {log.resourceId}</small></div>
          <time>{new Date(log.createdAt).toLocaleString()}</time>
        </div>)}
        {!auditLogs.length && <CivicPanel className="portal-empty"><p>No audit events have been recorded.</p></CivicPanel>}
      </div>}
      {activeTab === 'Technical' && <>
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>Service health</h2><p>Backend availability and database connectivity.</p></div></div>
          <div className="portal-stats">
            <PortalStat label="Backend API" value={systemHealth?.api?.status || 'Loading'} detail={systemHealth ? `${systemHealth.api.uptimeSeconds}s uptime` : ''} Icon={Activity} />
            <PortalStat label="MongoDB" value={systemHealth?.database?.status || 'Loading'} detail={systemHealth ? `Connection state ${systemHealth.database.readyState}` : ''} Icon={Building2} />
          </div>
        </section>
        <section className="portal-section">
          <div className="portal-section-heading"><div><h2>Failed requests and system events</h2><p>Recent API, authentication and notification failures with timestamps.</p></div></div>
          <div className="portal-record-list">
            {(systemHealth?.events || []).map(event => <div className="portal-record-row audit-row" key={event._id}>
              <div><b>{event.event}</b><small>{event.method} {event.path} · {event.statusCode || event.category}{event.errorType ? ` · ${event.errorType}` : ''}</small></div>
              <time>{new Date(event.createdAt).toLocaleString()}</time>
            </div>)}
            {!systemHealth?.events?.length && <CivicPanel className="portal-empty"><p>No technical errors or failed requests have been recorded.</p></CivicPanel>}
          </div>
        </section>
      </>}
      {activeTab === 'Citizen preview' && <AdminPreviewCitizen preview={citizenPreview} />}
      {activeTab === 'Officer preview' && <AdminPreviewOfficer preview={officerPreview} />}
    </PortalShell>
  );
}

function AdminComplaintDetails({ complaint, departments, busy, onSubmit, onAssign }) {
  const transitions = {
    SUBMITTED: ['PENDING_REVIEW'],
    PENDING_REVIEW: ['ACCEPTED', 'REJECTED', 'MORE_INFORMATION_REQUIRED'],
    ACCEPTED: ['ASSIGNED', 'IN_PROGRESS', 'REJECTED'],
    REJECTED: [],
    MORE_INFORMATION_REQUIRED: ['PENDING_REVIEW', 'REJECTED'],
    ASSIGNED: ['IN_PROGRESS'],
    IN_PROGRESS: ['RESOLVED'],
    RESOLVED: ['CLOSED', 'PENDING_REVIEW'],
    CLOSED: ['PENDING_REVIEW']
  };
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [departmentId, setDepartmentId] = useState(complaint.assignedDepartment?._id || '');
  const currentStatus = normalizeComplaintStatus(complaint.status);
  const available = transitions[currentStatus] || [];
  return (
    <CivicPanel className="portal-complaint-detail">
      <div className="portal-detail-title"><div><span className="eyebrow">{complaint.complaintId}</span><h2>{complaint.title}</h2></div><span className="portal-status">{complaintStatusLabel(complaint.status)}</span></div>
      <p className="portal-detail-meta">{complaint.category} · {complaint.priority} · {complaint.location}</p>
      {complaint.landmark && <p className="portal-detail-meta">Landmark: {complaint.landmark}</p>}
      <p className="portal-description">{complaint.description}</p>
      <EvidenceGallery complaintId={complaint.complaintId || complaint._id} evidence={complaint.evidence || []} />
      {complaint.history?.length > 0 && <div className="portal-action-block"><h3>Workflow history</h3>
        {complaint.history.map((entry, index) => <p className="portal-note" key={`${entry.status}-${index}`}>{entry.previousStatus ? `${complaintStatusLabel(entry.previousStatus)} → ` : ''}{complaintStatusLabel(entry.status)}: {entry.note}<small>{new Date(entry.changedAt).toLocaleString()} · {entry.actorRole}</small></p>)}
      </div>}
      {['ACCEPTED', 'ASSIGNED'].includes(currentStatus) && <form className="portal-action-block" onSubmit={event => onAssign(event, complaint, departmentId)}>
        <h3>Assign department</h3>
        <select required value={departmentId} onChange={event => setDepartmentId(event.target.value)}>
          <option value="">Choose active department</option>
          {departments.filter(item => item.isActive).map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
        </select>
        <CivicButton variant="secondary" disabled={busy || !departmentId}>Assign</CivicButton>
      </form>}
      <form className="portal-action-block" onSubmit={event => onSubmit(event, complaint, status, reason)}>
        <h3>Update workflow</h3>
        <select required value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">Choose an allowed next status</option>
          {available.map(value => <option key={value} value={value}>{complaintStatusLabel(value)}</option>)}
        </select>
        <textarea required minLength="3" maxLength="500" rows="2" value={reason} onChange={event => setReason(event.target.value)} placeholder="Record the reason for this action" />
        <CivicButton className="dash-primary" disabled={busy || !status}>Update status</CivicButton>
      </form>
    </CivicPanel>
  );
}

function AdminPreviewCitizen({ preview }) {
  return <section className="portal-section">
    <div className="portal-section-heading"><div><h2>Citizen workspace preview</h2><p>Read-only platform-wide snapshot; this does not impersonate a citizen.</p></div></div>
    <div className="portal-stats">
      <PortalStat label="All complaints" value={preview?.total} Icon={ClipboardList} />
      <PortalStat label="Awaiting action" value={preview?.pending} Icon={Clock3} />
      <PortalStat label="Resolved" value={preview?.resolved} Icon={CheckCircle2} />
    </div>
    <h3>Recent complaints</h3>
    <div className="portal-record-list">{(preview?.recentComplaints || []).map(item => <div className="portal-record-row" key={item._id}>
      <div><b>{item.title}</b><small>{item.complaintId} · {item.category}</small></div><span className="portal-status">{complaintStatusLabel(item.status)}</span>
    </div>)}</div>
  </section>;
}

function AdminPreviewOfficer({ preview }) {
  return <section className="portal-section">
    <div className="portal-section-heading"><div><h2>Officer queue preview</h2><p>Read-only platform queue summary; officer permissions remain server-enforced.</p></div></div>
    <div className="portal-stats">
      <PortalStat label="Pending review" value={preview?.pending} Icon={ClipboardList} />
      <PortalStat label="In progress" value={preview?.inProgress} Icon={Clock3} />
      <PortalStat label="Overdue" value={preview?.overdue} Icon={AlertTriangle} />
    </div>
    <ComplaintList complaints={preview?.queue || []} selectedId="" onSelect={() => {}} />
  </section>;
}

function BriefcaseIcon(props) {
  return <Building2 {...props} />;
}

function DashboardStep({ number, text, active = false }) {
  return (
    <div className={`dash-journey-step ${active ? 'active' : ''}`}>
      <span>{number}</span>
      <b>{text}</b>
    </div>
  );
}
