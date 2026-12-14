import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, BriefcaseBusiness,
  CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardList,
  Clock3, Download, FileText, Filter, Gauge, Headphones, MapPin, Menu, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Siren, SlidersHorizontal, Sparkles, Users, X, Zap,
  Map as MapIcon, Building2, BarChart3, LogOut, LockKeyhole, Eye, EyeOff, Camera, LocateFixed,
  Paperclip, CheckCircle2, RefreshCw, Archive, ArchiveRestore, Pencil, Save,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Circle, MapContainer, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { categories, demoTickets, technicians, type Priority, type Ticket, type TicketStatus } from './data';
import { isSupabaseConfigured, supabase } from './lib/supabase';

type Page = 'Overview' | 'Tickets' | 'Live map' | 'Technicians' | 'Transformers' | 'Reports' | 'Users' | 'Settings';
type NotificationItem = { id: string; title: string; message: string; created_at: string; read_at: string | null; user_id: string | null };
type UserProfile = { full_name: string; email: string; phone: string; staff_id: string; district_name: string; designation: string };
type ManagedAccountForm = UserProfile & { password: string; role: string };
type ProfileStatus = 'loading' | 'ready' | 'required' | 'error';
type TicketRow = Record<string, unknown> & {
  id: string;
  ticket_code: string;
  description: string;
  address: string | null;
  district_name?: string | null;
  latitude: number | null;
  longitude: number | null;
  technician_notes?: string | null;
  materials_used?: string | null;
  resolution?: string | null;
  priority: Priority;
  status: TicketStatus;
  created_at: string;
  resolved_at: string | null;
  reporter_name?: string | null;
  reporter_phone?: string | null;
  reporter_email?: string | null;
  archived_at?: string | null;
  category?: { name?: string } | null;
  service_area?: { name?: string } | null;
  technician?: { full_name?: string } | null;
  transformer?: { asset_code?: string } | null;
};
type TicketEdit = Pick<Ticket, 'category' | 'description' | 'location' | 'area' | 'reporter'> & {
  reporterPhone: string;
  reporterEmail: string;
};

const navigation: { name: Page; icon: typeof Gauge }[] = [
  { name: 'Overview', icon: Gauge },
  { name: 'Tickets', icon: ClipboardList },
  { name: 'Live map', icon: MapIcon },
  { name: 'Technicians', icon: Users },
  { name: 'Transformers', icon: Zap },
  { name: 'Reports', icon: BarChart3 },
];
const management: { name: Page; icon: typeof Gauge }[] = [
  { name: 'Users', icon: ShieldCheck },
  { name: 'Settings', icon: Settings },
];
const chartData = [
  { day: 'Mon', tickets: 26, resolved: 18 }, { day: 'Tue', tickets: 38, resolved: 24 },
  { day: 'Wed', tickets: 31, resolved: 22 }, { day: 'Thu', tickets: 49, resolved: 34 },
  { day: 'Fri', tickets: 41, resolved: 29 }, { day: 'Sat', tickets: 56, resolved: 39 },
  { day: 'Sun', tickets: 34, resolved: 26 },
];
const categoryData = [
  { name: 'Power outage', value: 32, color: '#f0a34a' },
  { name: 'LV fault', value: 24, color: '#eab744' },
  { name: 'Transformer', value: 18, color: '#9a7af7' },
  { name: 'Cable / pole', value: 15, color: '#4bc49a' },
  { name: 'Other', value: 11, color: '#8a98ab' },
];
const center: [number, number] = [5.59, -0.19];
const districts = [
  'Regional Office', 'Koforidua', 'Tafo', 'Asesewa', 'Suhum', 'Nkawkaw',
  'Mpraeso', 'Donkorkrom', 'New Abirem', 'Kade', 'Akwatia', 'Asamakese', 'Akim Oda',
];
const statusColors: Record<string, string> = {
  New: 'green', Acknowledged: 'amber', Assigned: 'violet', 'In Progress': 'amber',
  'Awaiting Materials': 'amber', Resolved: 'green', Verified: 'green', Closed: 'gray', Reopened: 'red',
};
const priorityColors: Record<string, string> = {
  Critical: '#ed5b5b', High: '#ed9b47', Medium: '#e5c34e', Low: '#41b88a',
};

function BrandContent() {
  return (
    <>
      <img className="brand-logo" src="/ecg-logo.jpg" alt="" />
      <span>Eastern Operation FaultHub</span>
    </>
  );
}

function mapRow(row: TicketRow): Ticket {
  return {
    id: row.ticket_code || row.id,
    category: row.category?.name || 'Other',
    description: row.description,
    location: row.address || 'Location not provided',
    area: row.district_name || row.service_area?.name || 'Unassigned area',
    districtName: row.district_name || undefined,
    priority: row.priority,
    status: row.status,
    reporter: row.reporter_name || 'Customer',
    reporterPhone: row.reporter_phone || '',
    reporterEmail: row.reporter_email || '',
    archivedAt: row.archived_at || undefined,
    technician: row.technician?.full_name || 'Unassigned',
    transformer: row.transformer?.asset_code || undefined,
    time: new Date(row.created_at).toLocaleString(),
    latitude: row.latitude ?? 5.59,
    longitude: row.longitude ?? -0.19,
    notes: row.technician_notes || '',
    materialsUsed: row.materials_used || '',
    resolution: row.resolution || '',
    resolvedAt: row.resolved_at || undefined,
  };
}

async function getFunctionErrorMessage(error: { message: string; context?: unknown }): Promise<string> {
  if (error.context instanceof Response) {
    const body: unknown = await error.context.clone().json().catch(() => null);
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error;
  }
  return error.message;
}

function App() {
  const [page, setPage] = useState<Page>('Overview');
  const [tickets, setTickets] = useState<Ticket[]>(demoTickets);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All status');
  const [showReport, setShowReport] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [toast, setToast] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([
    { id: 'demo-1', title: 'Critical fault reported', message: 'A new HT fault needs immediate review.', created_at: new Date().toISOString(), read_at: null, user_id: null },
    { id: 'demo-2', title: 'Technician update', message: 'A field team updated a transformer inspection.', created_at: new Date(Date.now() - 3600000).toISOString(), read_at: null, user_id: null },
    { id: 'demo-3', title: 'Resolved ticket', message: 'A streetlight fault was marked as resolved.', created_at: new Date(Date.now() - 7200000).toISOString(), read_at: new Date().toISOString(), user_id: null },
  ]);
  const [session, setSession] = useState<{ user: { id: string; email?: string; user_metadata?: Record<string, string> } } | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    return hash.get('type') === 'recovery' || query.get('type') === 'recovery';
  });
  const [userRole, setUserRole] = useState('administrator');
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [loadError, setLoadError] = useState('');
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>(isSupabaseConfigured ? 'loading' : 'ready');
  const [profileError, setProfileError] = useState('');
  const [profileDetails, setProfileDetails] = useState<UserProfile>({ full_name: '', email: '', phone: '', staff_id: '', district_name: '', designation: '' });

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setLoadError(error.message);
      setSession(data.session as typeof session);
      setProfileStatus(data.session ? 'loading' : 'ready');
      setLoading(false);
    });
    const { data: authListener } = supabase.auth.onAuthStateChange((event, currentSession) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      setSession(currentSession as typeof session);
      setProfileStatus(currentSession ? 'loading' : 'ready');
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session) return;
    const client = supabase;
    let active = true;
    setLoading(true);
    setProfileStatus('loading');
    const loadWorkspace = async () => {
      const loadTicketRows = async () => {
        const rows: TicketRow[] = [];
        const pageSize = 500;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await client.from('tickets')
            .select('id,ticket_code,reporter_name,description,address,district_name,latitude,longitude,priority,status,created_at,resolved_at,technician_notes,materials_used,resolution,archived_at,category:fault_categories(name),service_area:service_areas(name),technician:technicians(full_name),transformer:transformers(asset_code)')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
          if (error) return { data: null, error };
          const page = (data || []) as unknown as TicketRow[];
          rows.push(...page);
          if (page.length < pageSize) return { data: rows, error: null };
        }
      };
      const profileResult = await client.from('profiles')
        .select('full_name,email,phone,staff_id,district_name,designation,must_complete_registration,roles(name)')
        .eq('id', session.user.id)
        .single();
      if (!active) return;
      if (profileResult.error) {
        setProfileError(`Unable to verify your account setup: ${profileResult.error.message}`);
        setProfileStatus('error');
      } else {
        const role = (profileResult.data.roles as { name?: string } | null)?.name;
        if (role) setUserRole(role);
        const profile = profileResult.data;
        setProfileDetails({
          full_name: profile.full_name || '',
          email: profile.email || session.user.email || '',
          phone: profile.phone || '',
          staff_id: profile.staff_id || '',
          district_name: profile.district_name || '',
          designation: profile.designation || '',
        });
        setProfileStatus(profile.must_complete_registration ? 'required' : 'ready');
      }
      const ticketsResult = await loadTicketRows();
      if (!active) return;
      if (ticketsResult.error) setLoadError(ticketsResult.error.message);
      else if (ticketsResult.data) setTickets(ticketsResult.data.map((row) => mapRow(row as unknown as TicketRow)));
      setLoading(false);
    };
    void loadWorkspace();
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const activeTickets = useMemo(() => tickets.filter((ticket) => !ticket.archivedAt), [tickets]);
  const filteredTickets = useMemo(() => tickets.filter((ticket) => {
    const matchesQuery = [ticket.id, ticket.category, ticket.location, ticket.reporter, ticket.technician, ticket.area, ticket.transformer]
      .some((value) => value?.toLowerCase().includes(query.toLowerCase()));
    const matchesArchive = filter === 'Archived' ? Boolean(ticket.archivedAt) : !ticket.archivedAt;
    const matchesStatus = filter === 'All status' || filter === 'Archived' || ticket.status === filter;
    return matchesQuery && matchesArchive && matchesStatus;
  }), [tickets, query, filter]);

  const notify = useCallback((message: string) => setToast(message), []);
  const toggleNotifications = async () => {
    const opening = !notificationOpen;
    setNotificationOpen(opening);
    if (opening && supabase && session) {
      const { data, error } = await supabase.from('notifications').select('id,title,message,created_at,read_at,user_id').order('created_at', { ascending: false }).limit(20);
      if (error) notify(`Unable to load notifications: ${error.message}`);
      else if (data) setNotifications(data as NotificationItem[]);
    }
  };
  const markNotificationRead = async (item: NotificationItem) => {
    if (!item.read_at && supabase && session && item.user_id === session.user.id && !item.id.startsWith('demo-')) {
      const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', item.id);
      if (error) { notify(`Unable to update notification: ${error.message}`); return; }
    }
    setNotifications((current) => current.map((notification) => notification.id === item.id ? { ...notification, read_at: new Date().toISOString() } : notification));
  };
  const visibleNavigation = userRole === 'customer'
    ? navigation.filter(({ name }) => ['Overview', 'Tickets', 'Live map'].includes(name))
    : userRole === 'technician'
      ? navigation.filter(({ name }) => ['Overview', 'Tickets', 'Live map'].includes(name))
      : userRole === 'supervisor'
        ? navigation.filter(({ name }) => name !== 'Users')
        : navigation;
  const visibleManagement = userRole === 'administrator' ? management : [];
  const updateTicket = async (ticket: Ticket, nextStatus: TicketStatus) => {
    if (supabase && session) {
      const { data, error } = await supabase.from('tickets').select('id').eq('ticket_code', ticket.id).single();
      if (error) { notify(`Unable to update ticket: ${error.message}`); return; }
      const { error: updateError } = await supabase.from('tickets').update({ status: nextStatus }).eq('id', data.id);
      if (updateError) { notify(`Unable to update ticket: ${updateError.message}`); return; }
    }
    setTickets((current) => current.map((item) => item.id === ticket.id ? { ...item, status: nextStatus } : item));
    setSelectedTicket({ ...ticket, status: nextStatus });
    notify(`${ticket.id} moved to ${nextStatus}`);
  };
  const assignTicket = async (ticket: Ticket, technicianName: string) => {
    let nextStatus = ticket.status;
    if (technicianName !== 'Unassigned' && ['New', 'Acknowledged', 'Reopened'].includes(ticket.status)) nextStatus = 'Assigned';
    if (supabase && session) {
      let technicianId: string | null = null;
      let teamId: string | null = null;
      if (technicianName !== 'Unassigned') {
        const { data: technician, error } = await supabase.from('technicians').select('id,team_id').eq('full_name', technicianName).single();
        if (error) { notify(`Unable to load technician: ${error.message}`); return; }
        technicianId = technician.id;
        teamId = technician.team_id;
      }
      const { data: row, error: ticketError } = await supabase.from('tickets').select('id').eq('ticket_code', ticket.id).single();
      if (ticketError) { notify(`Unable to load ticket: ${ticketError.message}`); return; }
      if (ticket.status === 'New' && nextStatus === 'Assigned') {
        const { error: ackError } = await supabase.from('tickets').update({ status: 'Acknowledged' }).eq('id', row.id);
        if (ackError) { notify(`Unable to acknowledge ticket: ${ackError.message}`); return; }
      }
      const { error: updateError } = await supabase.from('tickets').update({
        assigned_technician_id: technicianId,
        assigned_team_id: teamId,
        ...(nextStatus !== ticket.status ? { status: nextStatus } : {}),
      }).eq('id', row.id);
      if (updateError) { notify(`Unable to assign ticket: ${updateError.message}`); return; }
    }
    const updated = { ...ticket, technician: technicianName, status: nextStatus };
    setTickets((current) => current.map((item) => item.id === ticket.id ? updated : item));
    setSelectedTicket(updated);
    notify(technicianName === 'Unassigned' ? `${ticket.id} unassigned` : `${ticket.id} assigned to ${technicianName}`);
  };
  const saveTicketWork = async (ticket: Ticket, notes: string, materialsUsed: string, resolution: string) => {
    if (supabase && session) {
      const { data: row, error: ticketError } = await supabase.from('tickets').select('id').eq('ticket_code', ticket.id).single();
      if (ticketError) { notify(`Unable to load ticket: ${ticketError.message}`); return; }
      const { error } = await supabase.from('tickets').update({ technician_notes: notes, materials_used: materialsUsed, resolution }).eq('id', row.id);
      if (error) { notify(`Unable to save technician notes: ${error.message}`); return; }
      const { data: technician } = await supabase.from('technicians').select('id').eq('user_id', session.user.id).maybeSingle();
      const { error: logError } = await supabase.from('technician_updates').insert({
        ticket_id: row.id,
        technician_id: technician?.id ?? null,
        update_type: 'note',
        notes: [notes, materialsUsed ? `Materials: ${materialsUsed}` : '', resolution ? `Resolution: ${resolution}` : ''].filter(Boolean).join('\n'),
      });
      if (logError) { notify(`Work details saved, but activity logging failed: ${logError.message}`); return; }
    }
    const updated = { ...ticket, notes, materialsUsed, resolution };
    setTickets((current) => current.map((item) => item.id === ticket.id ? updated : item));
    setSelectedTicket(updated);
    notify('Work details saved');
  };
  const changePriority = async (ticket: Ticket, priority: Priority) => {
    if (supabase && session) {
      const { error } = await supabase.from('tickets').update({ priority }).eq('ticket_code', ticket.id);
      if (error) { notify(`Unable to change priority: ${error.message}`); return; }
    }
    const updated = { ...ticket, priority };
    setTickets((current) => current.map((item) => item.id === ticket.id ? updated : item));
    setSelectedTicket(updated);
    notify(`${ticket.id} priority changed to ${priority}`);
  };
  const editTicketDetails = async (ticket: Ticket, details: TicketEdit): Promise<boolean> => {
    const normalized = {
      ...details,
      category: details.category.trim(),
      description: details.description.trim(),
      location: details.location.trim(),
      area: details.area.trim(),
      reporter: details.reporter.trim(),
      reporterPhone: details.reporterPhone.trim(),
      reporterEmail: details.reporterEmail.trim(),
    };
    if (!normalized.category || normalized.description.length < 10 || !normalized.location || !normalized.reporter) {
      notify('Complete the required ticket fields. Description must be at least 10 characters.');
      return false;
    }
    if (supabase && session) {
      const { data: categoryRow, error: categoryError } = await supabase.from('fault_categories').select('id').eq('name', normalized.category).single();
      if (categoryError) { notify(`Unable to find fault category: ${categoryError.message}`); return false; }
      const { error } = await supabase.from('tickets').update({
        category_id: categoryRow.id,
        description: normalized.description,
        address: normalized.location,
        district_name: normalized.area || null,
        reporter_name: normalized.reporter,
        reporter_phone: normalized.reporterPhone || null,
        reporter_email: normalized.reporterEmail || null,
      }).eq('ticket_code', ticket.id);
      if (error) { notify(`Unable to edit ticket: ${error.message}`); return false; }
    }
    const updated = {
      ...ticket,
      ...normalized,
      area: normalized.area || ticket.area,
      districtName: normalized.area || undefined,
    };
    setTickets((current) => current.map((item) => item.id === ticket.id ? updated : item));
    setSelectedTicket(updated);
    notify(`${ticket.id} updated`);
    return true;
  };
  const setTicketArchived = async (ticket: Ticket, archived: boolean): Promise<boolean> => {
    if (userRole !== 'administrator') {
      notify('Only administrators can archive or restore tickets.');
      return false;
    }
    const archivedAt = archived ? new Date().toISOString() : undefined;
    if (supabase && session) {
      const { error } = await supabase.from('tickets').update({
        archived_at: archivedAt || null,
        archived_by: archived ? session.user.id : null,
      }).eq('ticket_code', ticket.id);
      if (error) { notify(`Unable to ${archived ? 'archive' : 'restore'} ticket: ${error.message}`); return false; }
    }
    const updated = { ...ticket, archivedAt };
    setTickets((current) => current.map((item) => item.id === ticket.id ? updated : item));
    setSelectedTicket(updated);
    notify(archived ? `${ticket.id} archived` : `${ticket.id} restored`);
    return true;
  };

  const completeRegistration = async (details: UserProfile & { password: string }): Promise<string | null> => {
    if (!supabase) return 'Connect Supabase to finish account registration.';
    const { data, error } = await supabase.functions.invoke('account-management', {
      body: { action: 'complete_registration', ...details },
    });
    if (error) return `Unable to complete registration: ${await getFunctionErrorMessage(error)}`;
    if (data?.error) return `Unable to complete registration: ${data.error}`;
    setProfileDetails({
      full_name: details.full_name,
      email: details.email,
      phone: details.phone,
      staff_id: details.staff_id,
      district_name: details.district_name,
      designation: details.designation,
    });
    setProfileStatus('ready');
    if (data?.warning) notify(data.warning);
    return null;
  };

  const completePasswordReset = async (password: string): Promise<string | null> => {
    if (!supabase) return 'Connect Supabase to reset your password.';
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return `Unable to update password: ${error.message}`;
    setPasswordRecovery(false);
    return null;
  };

  if (passwordRecovery) {
    return <PasswordRecoveryScreen
      onComplete={completePasswordReset}
      onCancel={() => {
        setPasswordRecovery(false);
        void supabase?.auth.signOut();
      }}
    />;
  }

  if (isSupabaseConfigured && session && profileStatus === 'loading') {
    return <div className="auth-page auth-gate"><div className="auth-form-side"><RefreshCw size={24} className="spin" /><p>Checking your account…</p></div></div>;
  }
  if (isSupabaseConfigured && session && profileStatus === 'error') {
    return <div className="auth-page auth-gate"><div className="auth-form-side"><div className="auth-error"><AlertTriangle size={15} />{profileError}</div><button className="button button-outline" onClick={() => { void supabase?.auth.signOut(); }}>Sign out</button></div></div>;
  }
  if (isSupabaseConfigured && session && profileStatus === 'required') {
    return <ProfileCompletionScreen profile={profileDetails} onComplete={completeRegistration} onSignOut={() => { void supabase?.auth.signOut(); }} />;
  }
  if (isSupabaseConfigured && !session && !loading) {
    return <AuthScreen error={loadError} onSignedIn={(currentSession) => { setProfileStatus('loading'); setSession(currentSession); }} />;
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="brand"><BrandContent /><button className="mobile-close icon-btn" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X size={18} /></button></div>
        <div className="workspace-switch"><div className="utility-avatar"><img src="/ecg-logo.jpg" alt="" /></div><div className="workspace-copy"><strong>Electricity Company of Ghana</strong><span>Operations workspace</span></div><ChevronDown size={16} /></div>
        <nav className="side-nav">
          <div className="nav-label">WORKSPACE</div>
          {visibleNavigation.map(({ name, icon: Icon }) => <button key={name} onClick={() => { setPage(name); setMobileMenu(false); }} className={`nav-item ${page === name ? 'active' : ''}`}><Icon size={18} /><span>{name}</span>          {name === 'Tickets' && <span className="nav-count">{activeTickets.filter((ticket) => !['Resolved', 'Verified', 'Closed'].includes(ticket.status)).length}</span>}</button>)}
          {visibleManagement.length > 0 && <><div className="nav-label management-label">MANAGE</div>
          {visibleManagement.map(({ name, icon: Icon }) => <button key={name} onClick={() => { setPage(name); setMobileMenu(false); }} className={`nav-item ${page === name ? 'active' : ''}`}><Icon size={18} /><span>{name}</span></button>)}</>}
        </nav>
        <div className="sidebar-bottom">
          <div className="support-card"><div className="support-icon"><Headphones size={17} /></div><strong>Need a hand?</strong><p>Our operations team is here to help.</p><button onClick={() => notify('Support desk: support@gridguard.example')}>Contact support <ArrowUpRight size={14} /></button></div>
          <div className="user-profile"><div className="profile-pic">AK</div><div className="profile-copy"><strong>{session?.user.user_metadata?.full_name || 'Adwoa K.'}</strong><span>{session ? `${session.user.email} · ${userRole}` : 'Operations manager'}</span></div><button className="icon-btn" aria-label="Account options" onClick={() => session && supabase?.auth.signOut()}>{session ? <LogOut size={17} /> : <MoreHorizontal size={18} />}</button></div>
        </div>
      </aside>
      {mobileMenu && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
      <main className="main-content">
        <header className="topbar">
          <button className="mobile-menu-btn icon-btn" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Operations</span><ChevronRight size={15} /><strong>{page}</strong></div>
          <div className="top-actions">
            <div className="search-wrap"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search anything..." /><kbd>⌘ K</kbd></div>
            <div className="notification-wrap"><button className="icon-btn top-bell" aria-label="Notifications" aria-expanded={notificationOpen} onClick={() => { void toggleNotifications(); }}><Bell size={18} />{notifications.some((item) => !item.read_at) && <i />}</button>{notificationOpen && <div className="notification-popover"><div className="notification-heading"><strong>Notifications</strong><span>{notifications.filter((item) => !item.read_at).length} unread</span></div>{notifications.length === 0 ? <div className="notification-empty">You’re all caught up.</div> : notifications.map((item) => <button className={`notification-item ${item.read_at ? '' : 'unread'}`} key={item.id} onClick={() => { void markNotificationRead(item); }}><i /><span><strong>{item.title}</strong><small>{item.message}</small><time>{new Date(item.created_at).toLocaleString()}</time></span></button>)}</div>}</div>
            <div className="top-divider" />
            <div className="today-label"><CalendarDays size={16} /><span>Today, 12 Dec</span></div>
          </div>
        </header>
        {loadError && <div className="error-banner"><AlertTriangle size={16} />{loadError}<button onClick={() => setLoadError('')} aria-label="Dismiss error"><X size={14} /></button></div>}
        {loading && <div className="loading-banner"><RefreshCw size={15} className="spin" /> Connecting to Supabase…</div>}
        {!isSupabaseConfigured && <div className="demo-banner"><Sparkles size={14} /> Demo workspace <span>Connect Supabase to enable secure, persistent data.</span><button onClick={() => setPage('Settings')}>Setup <ArrowUpRight size={13} /></button></div>}
        {page === 'Overview' && <Dashboard tickets={activeTickets} role={userRole} onShowTickets={() => setPage('Tickets')} onReport={() => setShowReport(true)} onSelect={setSelectedTicket} />}
        {page === 'Tickets' && <TicketsPage tickets={filteredTickets} query={query} onQuery={setQuery} filter={filter} onFilter={setFilter} onReport={() => setShowReport(true)} onSelect={setSelectedTicket} role={userRole} />}
        {page === 'Live map' && <MapPage tickets={activeTickets} onSelect={setSelectedTicket} />}
        {page === 'Technicians' && <TechniciansPage />}
        {page === 'Transformers' && <TransformersPage />}
        {page === 'Reports' && <ReportsPage tickets={activeTickets} notify={notify} />}
        {page === 'Users' && <UsersPage role={userRole} notify={notify} />}
        {page === 'Settings' && <SettingsPage notify={notify} />}
      </main>
      <div className="mobile-bottom-nav">{visibleNavigation.slice(0, 4).map(({ name, icon: Icon }) => <button key={name} onClick={() => setPage(name)} className={page === name ? 'selected' : ''}><Icon size={18} /><span>{name === 'Overview' ? 'Home' : name === 'Live map' ? 'Map' : name}</span></button>)}<button className="mobile-report" onClick={() => setShowReport(true)}><Plus size={19} /><span>Report</span></button></div>
      {showReport && <ReportModal tickets={activeTickets} onClose={() => setShowReport(false)} onCreated={(ticket) => setTickets((current) => [ticket, ...current])} notify={notify} session={session} />}
      {selectedTicket && <TicketDrawer ticket={selectedTicket} role={userRole} notify={notify} onClose={() => setSelectedTicket(null)} onUpdate={updateTicket} onAssign={assignTicket} onPriorityChange={changePriority} onSaveWork={saveTicketWork} onEdit={editTicketDetails} onArchive={setTicketArchived} />}
      {toast && <div className="toast"><CheckCircle2 size={17} />{toast}</div>}
    </div>
  );
}

function Dashboard({ tickets, role, onShowTickets, onReport, onSelect }: { tickets: Ticket[]; role: string; onShowTickets: () => void; onReport: () => void; onSelect: (ticket: Ticket) => void }) {
  const isCustomer = role === 'customer';
  const openCount = tickets.filter((ticket) => !['Resolved', 'Verified', 'Closed'].includes(ticket.status)).length;
  const criticalCount = tickets.filter((ticket) => ticket.priority === 'Critical' && !['Resolved', 'Verified', 'Closed'].includes(ticket.status)).length;
  const resolvedToday = tickets.filter((ticket) => {
    if (!['Resolved', 'Verified', 'Closed'].includes(ticket.status)) return false;
    if (ticket.resolvedAt) return new Date(ticket.resolvedAt).toDateString() === new Date().toDateString();
    return /(min ago|hrs? ago|Just now)/i.test(ticket.time);
  }).length;
  const metricCards = [
    { title: 'Open tickets', value: openCount.toString().padStart(2, '0'), change: '+12.5%', trend: 'up', icon: ClipboardList, color: 'blue', note: 'vs. last week' },
    { title: 'Critical faults', value: criticalCount.toString().padStart(2, '0'), change: 'Needs attention', trend: 'alert', icon: Siren, color: 'red', note: '2 unassigned' },
    { title: 'In progress', value: tickets.filter((ticket) => ticket.status === 'In Progress').length.toString().padStart(2, '0'), change: '+4.2%', trend: 'up', icon: Activity, color: 'violet', note: 'vs. last week' },
    { title: 'Resolved today', value: resolvedToday.toString().padStart(2, '0'), change: '+8.1%', trend: 'up', icon: Check, color: 'green', note: 'vs. last week' },
  ];
  const priorityTickets = isCustomer ? tickets : tickets.filter((ticket) => ticket.priority === 'Critical' || ticket.priority === 'High');
  return <div className={`page-wrap ${(role === 'customer' || role === 'technician') ? 'restricted-dashboard' : ''} ${isCustomer ? 'customer-dashboard' : ''}`}>
    <div className="page-heading"><div><div className="eyebrow"><span className="live-dot" /> LIVE OPERATIONS</div><h1>Good morning, Adwoa <span className="wave">✦</span></h1><p>Here’s what’s happening across your grid today.</p></div><div className="heading-actions"><button className="button button-outline" onClick={onShowTickets}><ClipboardList size={16} /> All tickets</button><button className="button button-primary" onClick={onReport}><Plus size={17} /> Report a fault</button></div></div>
    <div className="metrics-grid">{metricCards.map(({ title, value, change, trend, icon: Icon, color, note }) => <div className="metric-card" key={title}><div className="metric-top"><span>{title}</span><div className={`metric-icon ${color}`}><Icon size={17} /></div></div><div className="metric-bottom"><strong>{value}</strong><div className="metric-foot"><span className={`trend ${trend}`}>{trend === 'up' ? <ArrowUpRight size={13} /> : <AlertTriangle size={13} />}{change}</span><span>{note}</span></div></div></div>)}</div>
    <div className="dashboard-grid">
      <section className="panel trend-panel"><div className="panel-heading"><div><h2>Fault activity</h2><p>Reported vs. resolved tickets this week</p></div><button className="select-button">This week <ChevronDown size={14} /></button></div><div className="chart-legend"><span><i className="legend-dot report-dot" />Reported <b>275</b></span><span><i className="legend-dot resolved-dot" />Resolved <b>192</b></span></div><div className="chart-container"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}><defs><linearGradient id="reportedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#eab744" stopOpacity={0.19} /><stop offset="100%" stopColor="#eab744" stopOpacity={0} /></linearGradient><linearGradient id="resolvedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4bc49a" stopOpacity={0.15} /><stop offset="100%" stopColor="#4bc49a" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#eef1f5" vertical={false} /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8b94a3', fontSize: 11 }} dy={9} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#a0a8b5', fontSize: 11 }} /><Tooltip contentStyle={{ border: '1px solid #e8ebf0', borderRadius: 9, fontSize: 12, boxShadow: '0 6px 18px #172a3b12' }} /><Area type="monotone" dataKey="tickets" name="Reported" stroke="#c89525" strokeWidth={2} fill="url(#reportedFill)" /><Area type="monotone" dataKey="resolved" name="Resolved" stroke="#4bc49a" strokeWidth={2} fill="url(#resolvedFill)" /></AreaChart></ResponsiveContainer></div></section>
      <section className="panel category-panel"><div className="panel-heading"><div><h2>Fault breakdown</h2><p>By reported category</p></div><button className="icon-btn" aria-label="More options"><MoreHorizontal size={19} /></button></div><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={categoryData} dataKey="value" nameKey="name" innerRadius={66} outerRadius={89} paddingAngle={3} stroke="none">{categoryData.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip contentStyle={{ border: '1px solid #e8ebf0', borderRadius: 9, fontSize: 12 }} /></PieChart></ResponsiveContainer><div className="donut-center"><strong>1,284</strong><span>Total faults</span></div></div><div className="category-legend">{categoryData.slice(0, 4).map((item) => <div key={item.name}><span><i style={{ backgroundColor: item.color }} />{item.name}</span><b>{item.value}%</b></div>)}</div></section>
    </div>
    <section className="panel tickets-panel"><div className="panel-heading table-heading"><div><h2>{isCustomer ? 'Your recent reports' : 'Priority attention'}</h2><p>{isCustomer ? 'Latest faults you have reported' : 'Tickets that may need your attention today'}</p></div><button className="text-button" onClick={onShowTickets}>View all tickets <ArrowUpRight size={14} /></button></div><div className="table-overflow"><table><thead><tr><th>TICKET</th><th>FAULT TYPE</th><th>LOCATION</th><th>PRIORITY</th><th>STATUS</th><th>ASSIGNEE</th><th>REPORTED</th><th /></tr></thead><tbody>{priorityTickets.slice(0, 5).map((ticket) => <tr key={ticket.id} onClick={() => onSelect(ticket)}><td><span className="ticket-code">{ticket.id}</span></td><td><span className="fault-cell"><span className={`fault-mini ${ticket.category.includes('Transformer') ? 'lavender' : ticket.category.includes('HT') ? 'rose' : ''}`}><Zap size={13} /></span>{ticket.category}</span></td><td><span className="location-cell"><MapPin size={13} />{ticket.location}</span></td><td><PriorityBadge priority={ticket.priority} /></td><td><StatusBadge status={ticket.status} /></td><td><span className="assignee"><span className="mini-avatar">{ticket.technician.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>{ticket.technician}</span></td><td className="muted-cell">{ticket.time}</td><td><button className="row-more" aria-label={`Open ${ticket.id}`}><ChevronRight size={15} /></button></td></tr>)}</tbody></table></div></section>
    <div className="bottom-grid"><section className="panel areas-panel"><div className="panel-heading"><div><h2>Service areas</h2><p>Active tickets by coverage area</p></div><button className="text-button" onClick={onShowTickets}>View all <ArrowUpRight size={14} /></button></div>{[['Accra Central', 46, '58%'], ['Accra East', 32, '42%'], ['Accra North', 28, '36%'], ['Accra West', 21, '28%'], ['Tema West', 15, '19%']].map(([area, count, width]) => <div className="area-row" key={area as string}><span>{area}</span><div className="area-track"><i style={{ width: width as string }} /></div><b>{count}</b></div>)}</section><section className="panel response-panel"><div className="panel-heading"><div><h2>Team performance</h2><p>Field response at a glance</p></div><button className="select-button">This month <ChevronDown size={14} /></button></div><div className="performance-stats"><div><span>Avg. response</span><strong>24<span> min</span></strong><small className="good-change"><ArrowDownRight size={13} /> 8 min faster</small></div><div><span>Resolution rate</span><strong>94<span>%</span></strong><small className="good-change"><ArrowUpRight size={13} /> 3.2% this month</small></div></div><div className="response-note"><div className="note-icon"><Sparkles size={15} /></div><p><strong>Great work, team!</strong> You’re resolving faults 12% faster than last month.</p></div></section></div>
    <div className="safety-strip"><ShieldCheck size={17} /><span><strong>Safety first.</strong> Electrical faults must only be handled by authorized personnel following approved isolation and PPE procedures.</span><button onClick={() => onShowTickets()}>Review safety protocol <ArrowUpRight size={13} /></button></div>
  </div>;
}

function TicketsPage({ tickets, query, onQuery, filter, onFilter, onReport, onSelect, role }: { tickets: Ticket[]; query: string; onQuery: (value: string) => void; filter: string; onFilter: (value: string) => void; onReport: () => void; onSelect: (ticket: Ticket) => void; role: string }) {
  const statuses = ['All status', 'New', 'Acknowledged', 'Assigned', 'In Progress', 'Awaiting Materials', 'Resolved', 'Verified', 'Closed', ...(role === 'administrator' ? ['Archived'] : [])];
  return <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">FAULT MANAGEMENT</div><h1>Fault tickets</h1><p>Review and manage reports from across the grid.</p></div><button className="button button-primary" onClick={onReport}><Plus size={17} /> Report a fault</button></div><section className="panel ticket-list-panel"><div className="list-toolbar"><div className="filter-search"><Search size={16} /><input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search ticket, location or technician..." /></div><div className="filter-actions"><label className="filter-select"><Filter size={15} /><select value={filter} onChange={(event) => onFilter(event.target.value)} aria-label="Filter by status">{statuses.map((status) => <option key={status}>{status}</option>)}</select><ChevronDown size={14} /></label><button className="button button-outline compact"><SlidersHorizontal size={15} /> Filters</button><button className="icon-btn" aria-label="More filters"><MoreHorizontal size={18} /></button></div></div><div className="table-overflow"><table><thead><tr><th>TICKET</th><th>FAULT TYPE</th><th>LOCATION / AREA</th><th>PRIORITY</th><th>STATUS</th><th>ASSIGNEE</th><th>REPORTED</th><th /></tr></thead><tbody>{tickets.map((ticket) => <tr key={ticket.id} onClick={() => onSelect(ticket)}><td><span className="ticket-code">{ticket.id}</span></td><td><span className="fault-cell"><span className="fault-mini"><Zap size={13} /></span>{ticket.category}</span></td><td><span className="location-cell"><MapPin size={13} />{ticket.location}<small>{ticket.area}</small></span></td><td><PriorityBadge priority={ticket.priority} /></td><td><StatusBadge status={ticket.status} /></td><td><span className="assignee"><span className="mini-avatar">{ticket.technician.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>{ticket.technician}</span></td><td className="muted-cell">{ticket.time}</td><td><button className="row-more" aria-label={`Open ${ticket.id}`}><ChevronRight size={15} /></button></td></tr>)}</tbody></table>{tickets.length === 0 && <div className="empty-state"><Search size={24} /><strong>No matching tickets</strong><span>Try changing your search or filters.</span></div>}</div><div className="table-footer"><span>Showing <strong>{tickets.length}</strong> tickets</span><div className="pagination"><button aria-label="Previous page"><ChevronLeft size={15} /></button><button className="current-page">1</button><button>2</button><button>3</button><span>…</span><button>12</button><button aria-label="Next page"><ChevronRight size={15} /></button></div></div></section></div>;
}

function PriorityBadge({ priority }: { priority: string }) { return <span className={`priority-badge ${priority.toLowerCase()}`}><i />{priority}</span>; }
function StatusBadge({ status }: { status: string }) { return <span className={`status-badge ${statusColors[status] || 'gray'}`}><i />{status}</span>; }

function MapPage({ tickets, onSelect }: { tickets: Ticket[]; onSelect: (ticket: Ticket) => void }) {
  return <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">FIELD OPERATIONS</div><h1>Live fault map</h1><p>Geographic overview of open faults and field activity.</p></div><div className="map-legend"><span><i style={{ background: priorityColors.Critical }} />Critical</span><span><i style={{ background: priorityColors.High }} />High</span><span><i style={{ background: priorityColors.Medium }} />Medium</span><span><i style={{ background: priorityColors.Low }} />Low</span><span><i style={{ background: '#41b88a' }} />Resolved</span></div></div><section className="panel map-panel"><MapContainer center={center} zoom={12} scrollWheelZoom className="leaflet-map"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />{tickets.map((ticket) => <Circle key={ticket.id} center={[ticket.latitude, ticket.longitude]} radius={ticket.priority === 'Critical' ? 190 : 130} pathOptions={{ color: ticket.status === 'Resolved' ? '#41b88a' : priorityColors[ticket.priority], fillColor: ticket.status === 'Resolved' ? '#41b88a' : priorityColors[ticket.priority], fillOpacity: 0.6, weight: 1 }}><Popup><div className="map-popup"><strong>{ticket.id}</strong><span>{ticket.category} · {ticket.priority}</span><p>{ticket.location}</p><button onClick={() => onSelect(ticket)}>View ticket <ArrowUpRight size={12} /></button></div></Popup></Circle>)}</MapContainer><div className="map-floating"><span><i className="live-dot" /> Live ticket locations</span><button onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${center[0]},${center[1]}`, '_blank', 'noopener,noreferrer')}><LocateFixed size={15} /> My location</button></div></section><div className="map-footer"><span><MapPin size={15} /> {tickets.length} reported faults across 5 service areas</span><span>Map data © OpenStreetMap contributors</span></div></div>;
}

function TechniciansPage() {
  const people = technicians.map((name, index) => ({ name, area: ['Accra Central', 'Accra East', 'Tema West', 'Accra North', 'Accra West'][index % 5], status: ['On duty', 'On duty', 'On job', 'Off duty'][index % 4], jobs: 8 + ((index * 7) % 18), initials: name.split(' ').map((part) => part[0]).join('') }));
  return <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">FIELD OPERATIONS</div><h1>Technicians</h1><p>Manage field teams and see who's available.</p></div><button className="button button-primary" onClick={() => window.alert('Team management is available in your Supabase workspace setup.')}><Plus size={17} /> Add technician</button></div><div className="metrics-grid team-metrics"><div className="metric-card"><div className="metric-top"><span>Active technicians</span><div className="metric-icon blue"><Users size={17} /></div></div><div className="metric-bottom"><strong>08<span className="metric-unit"> / 10</span></strong><div className="metric-foot"><span className="green-text">80% on duty</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Jobs in progress</span><div className="metric-icon violet"><Activity size={17} /></div></div><div className="metric-bottom"><strong>24</strong><div className="metric-foot"><span>Across all service areas</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Avg. response time</span><div className="metric-icon green"><Clock3 size={17} /></div></div><div className="metric-bottom"><strong>24<span className="metric-unit"> min</span></strong><div className="metric-foot"><span className="green-text">↓ 8 min this month</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Completed today</span><div className="metric-icon amber"><Check size={17} /></div></div><div className="metric-bottom"><strong>18</strong><div className="metric-foot"><span>12 awaiting review</span></div></div></div></div><section className="panel team-panel"><div className="panel-heading"><div><h2>Field team directory</h2><p>10 technicians · 5 service areas</p></div><button className="button button-outline compact"><Filter size={14} /> Filter</button></div><div className="team-grid">{people.map((person, index) => <article className="team-card" key={person.name}><div className={`team-avatar avatar-${index % 5}`}>{person.initials}</div><div className="team-person"><strong>{person.name}</strong><span><MapPin size={12} />{person.area}</span></div><span className={`duty-status ${person.status === 'On duty' ? 'duty' : person.status === 'On job' ? 'on-job' : 'off'}`}><i />{person.status}</span><div className="team-jobs"><span>Jobs this month</span><b>{person.jobs}</b></div><div className="team-progress"><i style={{ width: `${Math.min(person.jobs * 4, 94)}%` }} /></div></article>)}</div></section></div>;
}

function TransformersPage() {
  const units = ['TR-AC-042', 'TR-AC-019', 'TR-TE-108', 'TR-AC-057', 'TR-AC-023', 'TR-TE-044', 'TR-AC-091', 'TR-AC-033', 'TR-TE-071', 'TR-AC-062'];
  return <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">ASSET MANAGEMENT</div><h1>Transformers</h1><p>Monitor transformer assets and reported issues.</p></div><button className="button button-primary" onClick={() => window.alert('Transformer records are managed in your Supabase workspace.')}><Plus size={17} /> Add transformer</button></div><div className="metrics-grid team-metrics"><div className="metric-card"><div className="metric-top"><span>Registered units</span><div className="metric-icon blue"><Zap size={17} /></div></div><div className="metric-bottom"><strong>248</strong><div className="metric-foot"><span>Across 5 service areas</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Operational</span><div className="metric-icon green"><Check size={17} /></div></div><div className="metric-bottom"><strong>241</strong><div className="metric-foot"><span className="green-text">97.2% availability</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Under inspection</span><div className="metric-icon amber"><Eye size={17} /></div></div><div className="metric-bottom"><strong>05</strong><div className="metric-foot"><span>2 inspections due</span></div></div></div><div className="metric-card"><div className="metric-top"><span>Critical issues</span><div className="metric-icon red"><AlertTriangle size={17} /></div></div><div className="metric-bottom"><strong>02</strong><div className="metric-foot"><span className="red-text">Requires attention</span></div></div></div></div><section className="panel team-panel"><div className="panel-heading"><div><h2>Transformer asset register</h2><p>10 units shown · Updated moments ago</p></div><button className="button button-outline compact"><Search size={14} /> Search assets</button></div><div className="table-overflow"><table><thead><tr><th>ASSET ID</th><th>LOCATION</th><th>RATING</th><th>SUBSTATION</th><th>CONDITION</th><th>LAST INSPECTION</th><th /></tr></thead><tbody>{units.map((unit, index) => <tr key={unit}><td><span className="ticket-code">{unit}</span></td><td><span className="location-cell"><MapPin size={13} />{['Adabraka Market', 'Kaneshie Market', 'Tema Community 1', 'Osu Oxford Street', 'Madina Zongo', 'Teshie First Junction', 'Dansoman Estate', 'Achimota Mile 7', 'Spintex Baatsona', 'Labone Crescent'][index]}</span></td><td>{['500 kVA', '315 kVA', '800 kVA', '500 kVA', '250 kVA'][index % 5]}</td><td>{['Adabraka', 'Kaneshie', 'Tema West', 'Osu', 'Madina'][index % 5]} S/S</td><td><span className={`status-badge ${index === 0 || index === 1 ? 'red' : index === 5 ? 'amber' : 'green'}`}><i />{index === 0 ? 'Fire reported' : index === 1 ? 'Oil leakage' : index === 5 ? 'Inspection due' : 'Operational'}</span></td><td className="muted-cell">{index < 3 ? 'Today' : `${index + 2} days ago`}</td><td><button className="row-more" aria-label={`Open ${unit}`}><ChevronRight size={15} /></button></td></tr>)}</tbody></table></div></section></div>;
}

function ReportsPage({ tickets, notify }: { tickets: Ticket[]; notify: (message: string) => void }) {
  const exportCsv = () => {
    const header = ['Ticket ID', 'Fault category', 'Description', 'Location', 'Service area', 'Priority', 'Status', 'Technician', 'Reported'];
    const rows = tickets.map((ticket) => [ticket.id, ticket.category, ticket.description, ticket.location, ticket.area, ticket.priority, ticket.status, ticket.technician, ticket.time]);
    const csv = [header, ...rows].map((row) => row.map((field) => {
      const safe = String(field).replace(/^[\s]*[=+\-@]/, (prefix) => `'${prefix}`).replaceAll('"', '""');
      return `"${safe}"`;
    }).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    link.download = `ecg-fault-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    notify('CSV report downloaded');
  };
  const exportPdf = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) { notify('Allow pop-ups in your browser to print or save this PDF report.'); return; }
    printWindow.opener = null;
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] || character);
    const rows = tickets.map((ticket) => `<tr><td>${escapeHtml(ticket.id)}</td><td>${escapeHtml(ticket.category)}</td><td>${escapeHtml(ticket.location)}</td><td>${escapeHtml(ticket.area)}</td><td>${escapeHtml(ticket.priority)}</td><td>${escapeHtml(ticket.status)}</td><td>${escapeHtml(ticket.technician)}</td></tr>`).join('');
    printWindow.document.write(`<!doctype html><html><head><title>ECG fault report</title><style>body{font:12px Arial,sans-serif;color:#233143;padding:24px}h1{font-size:22px}p{color:#667487}table{width:100%;border-collapse:collapse;margin-top:22px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e6eaf0;font-size:10px}th{background:#f5f7fa;color:#57677b}@media print{body{padding:0}}</style></head><body><h1>Electricity Company of Ghana fault report</h1><p>Generated ${escapeHtml(new Date().toLocaleString())} · ${tickets.length} tickets</p><table><thead><tr><th>Ticket ID</th><th>Category</th><th>Location</th><th>Service area</th><th>Priority</th><th>Status</th><th>Technician</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);
    printWindow.document.close();
    printWindow.addEventListener('load', () => { printWindow.focus(); printWindow.print(); });
  };
  const reports = [
    { icon: CalendarDays, title: 'Daily fault report', desc: 'A complete snapshot of faults reported today.', tag: 'DAILY' },
    { icon: BarChart3, title: 'Weekly operations report', desc: 'A weekly summary of team activity and resolution rates.', tag: 'WEEKLY' },
    { icon: Zap, title: 'Transformer fault report', desc: 'All transformer faults, inspections, and repair history.', tag: 'ASSETS' },
    { icon: Users, title: 'Technician activity report', desc: 'Jobs assigned, response times, and work completed.', tag: 'TEAM' },
    { icon: AlertTriangle, title: 'Outstanding & overdue', desc: 'Open tickets that need follow-up or escalation.', tag: 'ACTION' },
    { icon: MapPin, title: 'Service area breakdown', desc: 'Fault volumes by area and reported category.', tag: 'AREA' },
  ];
  return <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">INSIGHTS & EXPORTS</div><h1>Reports</h1><p>Turn field activity into actionable insights.</p></div><div className="heading-actions"><button className="button button-outline" onClick={exportPdf}><FileText size={15} /> Print / Save PDF</button><button className="button button-primary" onClick={exportCsv}><Download size={16} /> Export all tickets</button></div></div><div className="report-stats"><div className="report-stat"><span>Total tickets</span><strong>{tickets.length.toLocaleString()}</strong><small>In current dataset</small></div><div className="report-stat"><span>Resolved this month</span><strong>186</strong><small className="green-text">↑ 12% vs. last month</small></div><div className="report-stat"><span>Average resolution</span><strong>4.2 <i>hrs</i></strong><small className="green-text">↓ 18 min this month</small></div><div className="report-stat"><span>Overdue tickets</span><strong className="red-text">07</strong><small>Across 3 service areas</small></div></div><div className="report-heading"><div><h2>Ready-to-use reports</h2><p>Download or share a report with your team.</p></div><button className="select-button">Last 30 days <ChevronDown size={14} /></button></div><div className="reports-grid">{reports.map(({ icon: Icon, title, desc, tag }) => <article className="report-card" key={title}><div className="report-card-top"><div className="report-icon"><Icon size={18} /></div><span>{tag}</span></div><h3>{title}</h3><p>{desc}</p><button onClick={exportCsv}>Generate report <ArrowUpRight size={14} /></button></article>)}</div><div className="export-note"><FileText size={17} /><div><strong>Printable PDF export</strong><span>Use Print / Save PDF to create a clean, printable ticket report from your current data.</span></div><button onClick={exportPdf}>Print report <ArrowUpRight size={13} /></button></div></div>;
}

function UsersPage({ role, notify }: { role: string; notify: (message: string) => void }) {
  const [users, setUsers] = useState<{ id: string; name: string; email: string; phone: string | null; role: string }[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(isSupabaseConfigured);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [createAccountError, setCreateAccountError] = useState('');
  const [accountForm, setAccountForm] = useState<ManagedAccountForm>({
    full_name: '', email: '', phone: '', staff_id: '', district_name: '', designation: '', password: '', role: 'customer',
  });
  const roleOptions = ['customer', 'technician', 'supervisor', 'administrator'];
  useEffect(() => {
    if (!supabase) {
      setUsers([
        { id: 'demo-1', name: 'Adwoa K.', email: 'adwoa@example.utility', phone: null, role: 'administrator' },
        ...technicians.slice(0, 4).map((name, index) => ({ id: `demo-${index + 2}`, name, email: `${name.toLowerCase().replace(' ', '.')}@example.utility`, phone: null, role: 'technician' })),
        { id: 'demo-6', name: 'Kwame Asante', email: 'kwame@example.com', phone: null, role: 'customer' },
      ]);
      return;
    }
    const client = supabase;
    let active = true;
    const loadAdministration = async () => {
      const profilesResult = await client.from('profiles').select('id,full_name,email,phone,roles(name)').order('full_name');
      if (!active) return;
      if (profilesResult.error) setLoadError(`Unable to load users: ${profilesResult.error.message}`);
      else if (profilesResult.data) setUsers(profilesResult.data.map((profile) => ({
        id: profile.id,
        name: profile.full_name || 'Unnamed user',
        email: profile.email,
        phone: profile.phone,
        role: (profile.roles as { name?: string } | null)?.name || 'customer',
      })));
      setLoadingUsers(false);
    };
    void loadAdministration();
    return () => { active = false; };
  }, [role]);
  const changeRole = async (id: string, nextRole: string) => {
    if (supabase && !id.startsWith('demo-')) {
      const { data: roleRow, error: roleError } = await supabase.from('roles').select('id').eq('name', nextRole).single();
      if (roleError) { notify(`Unable to load role: ${roleError.message}`); return; }
      const { error } = await supabase.from('profiles').update({ role_id: roleRow.id }).eq('id', id);
      if (error) { notify(`Unable to update user role: ${error.message}`); return; }
    }
    setUsers((current) => current.map((user) => user.id === id ? { ...user, role: nextRole } : user));
    notify('User role updated');
  };
  const visibleUsers = users.filter((user) => [user.name, user.email, user.role].some((value) => value.toLowerCase().includes(query.toLowerCase())));
  const openAccountForm = () => {
    setCreateAccountError('');
    setAccountForm({
      full_name: '',
      email: '',
      phone: '',
      staff_id: '',
      district_name: '',
      designation: '',
      password: '',
      role: 'customer',
    });
    setCreateAccountOpen(true);
  };
  const closeAccountForm = () => {
    setCreateAccountOpen(false);
    setAccountForm((current) => ({ ...current, password: '' }));
  };
  const createAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (role !== 'administrator') {
      setCreateAccountError('Only administrators can create accounts.');
      return;
    }
    if (!supabase) {
      setCreateAccountError('Connect Supabase and deploy the account-management function to create accounts.');
      return;
    }
    setCreatingAccount(true);
    setCreateAccountError('');
    const { data, error } = await supabase.functions.invoke('account-management', {
      body: { action: 'create_user', ...accountForm },
    });
    const invocationError = error ? await getFunctionErrorMessage(error) : null;
    if (invocationError || data?.error || !data?.user?.id) {
      setCreateAccountError(`Unable to create account: ${invocationError || data?.error || 'The server returned no user account.'}`);
      setCreatingAccount(false);
      return;
    }
    const userId = data.user.id as string;
    setUsers((current) => [...current, {
      id: userId,
      name: accountForm.full_name,
      email: accountForm.email,
      phone: accountForm.phone,
      role: accountForm.role,
    }]);
    setCreatingAccount(false);
    setCreateAccountOpen(false);
    setAccountForm((current) => ({ ...current, password: '' }));
    notify(data.warning || `Account created for ${accountForm.email}. Share the initial password securely; the user must change it at first sign-in.`);
  };
  return <div className="page-wrap">
    <div className="page-heading"><div><div className="eyebrow">ACCESS CONTROL</div><h1>Users & roles</h1><p>Manage team members and system access.</p></div>{role === 'administrator' && <button className="button button-primary" onClick={() => openAccountForm()}><Plus size={17} /> Create user account</button>}</div>
    <div className="role-cards">{[['Administrator', 'Full access to system settings, users, and all operational data.', 'dark'], ['Supervisor', 'Assign faults, monitor performance, and approve completed work.', 'purple'], ['Field technician', 'View assigned jobs and update field work progress.', 'blue'], ['Customer / reporter', 'Submit faults and track their own reports.', 'gray']].map(([roleName, desc, color]) => <div className={`role-card ${color}`} key={roleName}><div className="role-card-head"><ShieldCheck size={19} /><span>{users.filter((user) => user.role === roleName.toLowerCase().replace('field ', '').replace('customer / reporter', 'customer')).length} USERS</span></div><h3>{roleName}</h3><p>{desc}</p></div>)}</div>
    <section className="panel user-panel">
      <div className="panel-heading"><div><h2>Team members</h2><p>{users.length} accounts · Role changes are recorded and permission-checked.</p></div><label className="user-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search users" /></label></div>
      {loadError && <div className="error-banner"><AlertTriangle size={15} />{loadError}</div>}
      {loadingUsers ? <div className="empty-state"><RefreshCw size={22} className="spin" /><span>Loading users…</span></div> : <div className="table-overflow"><table><thead><tr><th>USER</th><th>EMAIL</th><th>PHONE</th><th>ROLE</th></tr></thead><tbody>{visibleUsers.map((user) => <tr key={user.id}><td><span className="assignee"><span className="mini-avatar">{user.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>{user.name}</span></td><td>{user.email}</td><td className="muted-cell">{user.phone || '—'}</td><td><select className="role-select" value={user.role} disabled={role !== 'administrator'} onChange={(event) => { void changeRole(user.id, event.target.value); }} aria-label={`Role for ${user.name}`}>{roleOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></td></tr>)}</tbody></table>{visibleUsers.length === 0 && <div className="empty-state"><Users size={24} /><strong>No matching users</strong><span>Try a different search.</span></div>}</div>}
    </section>
    {createAccountOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !creatingAccount) closeAccountForm(); }}>
      <div className="report-modal account-modal" role="dialog" aria-modal="true" aria-labelledby="create-account-title">
        <button type="button" className="modal-close icon-btn" onClick={closeAccountForm} aria-label="Close" disabled={creatingAccount}><X size={19} /></button>
        <div className="modal-header"><div className="report-icon"><LockKeyhole size={19} /></div><div><div className="eyebrow">ADMINISTRATOR PROVISIONING</div><h2 id="create-account-title">Create user account</h2><p>The user must change this initial password and finish registration after signing in.</p></div></div>
        {createAccountError && <div className="auth-error"><AlertTriangle size={15} />{createAccountError}</div>}
        <form onSubmit={createAccount}>
          <div className="form-grid">
            <label className="form-field">Full name<input value={accountForm.full_name} onChange={(event) => setAccountForm({ ...accountForm, full_name: event.target.value })} autoComplete="name" required minLength={2} /></label>
            <label className="form-field">Role<select value={accountForm.role} onChange={(event) => setAccountForm({ ...accountForm, role: event.target.value })} required>{roleOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
            <label className="form-field full-field">Username (work email)<input type="email" autoComplete="email" value={accountForm.email} onChange={(event) => setAccountForm({ ...accountForm, email: event.target.value })} required /></label>
            <label className="form-field full-field">Initial password<input type="password" autoComplete="new-password" value={accountForm.password} onChange={(event) => setAccountForm({ ...accountForm, password: event.target.value })} required minLength={10} /></label>
            <label className="form-field">Staff ID<input value={accountForm.staff_id} onChange={(event) => setAccountForm({ ...accountForm, staff_id: event.target.value })} required minLength={2} /></label>
            <label className="form-field">District name<select value={accountForm.district_name} onChange={(event) => setAccountForm({ ...accountForm, district_name: event.target.value })} required><option value="" disabled>Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
            <label className="form-field">Phone number<input type="tel" autoComplete="tel" value={accountForm.phone} onChange={(event) => setAccountForm({ ...accountForm, phone: event.target.value })} required minLength={7} /></label>
            <label className="form-field">Designation<input value={accountForm.designation} onChange={(event) => setAccountForm({ ...accountForm, designation: event.target.value })} required minLength={2} /></label>
          </div>
          <div className="modal-actions"><span><ShieldCheck size={13} /> Username is the email address.</span><button type="submit" className="button button-primary" disabled={creatingAccount}>{creatingAccount ? <><RefreshCw size={15} className="spin" /> Creating…</> : <>Create account <ArrowUpRight size={15} /></>}</button></div>
        </form>
      </div>
    </div>}
  </div>;
}

function SettingsPage({ notify }: { notify: (message: string) => void }) {
  const [settings, setSettings] = useState({
    organizationName: 'Electricity Company of Ghana',
    supportEmail: 'support@gridguard.example',
    region: 'Eastern Region',
    safetyWarning: true,
    criticalEscalation: true,
    emailNotifications: false,
    inAppNotifications: true,
  });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    client.from('workspace_settings').select('key,value').then(({ data, error }) => {
      if (!active) return;
      if (error) { notify(`Unable to load settings: ${error.message}`); return; }
      const values = new Map((data || []).map((row) => [row.key, row.value]));
      const text = (key: string, fallback: string) => typeof values.get(key) === 'string' ? values.get(key) as string : fallback;
      const toggle = (key: string, fallback: boolean) => typeof values.get(key) === 'boolean' ? values.get(key) as boolean : fallback;
      setSettings({
        organizationName: text('organization_name', 'Electricity Company of Ghana'),
        supportEmail: text('support_email', 'support@gridguard.example'),
        region: text('service_region', 'Eastern Region'),
        safetyWarning: toggle('safety_warning_enabled', true),
        criticalEscalation: toggle('critical_escalation_enabled', true),
        emailNotifications: toggle('email_notifications_enabled', false),
        inAppNotifications: toggle('in_app_notifications_enabled', true),
      });
    });
    return () => { active = false; };
  }, [notify]);
  const saveSettings = async () => {
    if (supabase) {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) { notify(`Unable to save settings: ${authError?.message || 'You are not signed in.'}`); return; }
      const rows = [
        ['organization_name', settings.organizationName],
        ['support_email', settings.supportEmail],
        ['service_region', settings.region],
        ['safety_warning_enabled', settings.safetyWarning],
        ['critical_escalation_enabled', settings.criticalEscalation],
        ['email_notifications_enabled', settings.emailNotifications],
        ['in_app_notifications_enabled', settings.inAppNotifications],
      ].map(([key, value]) => ({ key: String(key), value, updated_by: authData.user.id }));
      const { error } = await supabase.from('workspace_settings').upsert(rows, { onConflict: 'key' });
      if (error) { notify(`Unable to save settings: ${error.message}`); return; }
    }
    setSaved(true);
    notify('Workspace settings saved');
  };
  const updateSetting = <K extends keyof typeof settings>(key: K, value: (typeof settings)[K]) => {
    setSaved(false);
    setSettings((current) => ({ ...current, [key]: value }));
  };
  return (
    <div className="page-wrap">
      <div className="page-heading"><div><div className="eyebrow">WORKSPACE CONFIGURATION</div><h1>Settings</h1><p>Configure your workspace and notification preferences.</p></div></div>
      <div className="settings-layout">
        <div className="settings-menu"><button className="selected"><Building2 size={16} /> General</button><button><Bell size={16} /> Notifications</button><button><ShieldCheck size={16} /> Security & access</button><button><MapPin size={16} /> Service areas</button><button><BriefcaseBusiness size={16} /> Teams & categories</button><button><Paperclip size={16} /> File storage</button></div>
        <div className="settings-content">
          <div className="settings-title"><div><h2>Workspace details</h2><p>Basic information about your utility workspace.</p></div><div className="settings-logo"><img src="/ecg-logo.jpg" alt="" /></div></div>
          <label>Organization name<input value={settings.organizationName} onChange={(event) => updateSetting('organizationName', event.target.value)} /></label>
          <label>Support email<input type="email" value={settings.supportEmail} onChange={(event) => updateSetting('supportEmail', event.target.value)} /></label>
          <label>Default service region<select value={settings.region} onChange={(event) => updateSetting('region', event.target.value)}><option>Eastern Region</option><option>Greater Accra</option><option>Ashanti</option><option>Central</option></select></label>
          <div className="settings-separator" />
          <div className="settings-title"><div><h2>Supabase connection</h2><p>{isSupabaseConfigured ? 'Supabase is configured for this workspace.' : 'Connect Supabase to persist tickets and enable authentication.'}</p></div><span className={`connection-pill ${isSupabaseConfigured ? 'connected' : ''}`}><i />{isSupabaseConfigured ? 'Connected' : 'Not connected'}</span></div>
          {!isSupabaseConfigured && <div className="setup-callout"><LockKeyhole size={18} /><div><strong>Connect your Supabase project</strong><span>Copy <code>.env.example</code> to <code>.env.local</code>, then provide your project URL and anon key. Apply the migration in <code>supabase/migrations</code>.</span></div></div>}
          <div className="settings-separator" />
          <div className="settings-title"><div><h2>Safety & notifications</h2><p>Configure field reminders and notification channels.</p></div></div>
          <label className="toggle-row"><span><strong>Show electrical safety reminder</strong><small>Display safety warning before technicians begin a job.</small></span><input type="checkbox" checked={settings.safetyWarning} onChange={(event) => updateSetting('safetyWarning', event.target.checked)} /></label>
          <label className="toggle-row"><span><strong>Escalate critical faults</strong><small>Notify supervisors when a critical fault is reported.</small></span><input type="checkbox" checked={settings.criticalEscalation} onChange={(event) => updateSetting('criticalEscalation', event.target.checked)} /></label>
          <label className="toggle-row"><span><strong>Email notifications</strong><small>Queue email delivery when a mail provider is connected.</small></span><input type="checkbox" checked={settings.emailNotifications} onChange={(event) => updateSetting('emailNotifications', event.target.checked)} /></label>
          <label className="toggle-row"><span><strong>In-app notifications</strong><small>Show event alerts in the operations workspace.</small></span><input type="checkbox" checked={settings.inAppNotifications} onChange={(event) => updateSetting('inAppNotifications', event.target.checked)} /></label>
          <div className="settings-actions"><span>{saved ? <><Check size={14} /> Changes saved</> : ''}</span><button className="button button-primary" onClick={() => { void saveSettings(); }}>Save changes</button></div>
        </div>
      </div>
    </div>
  );
}

function isNearDuplicate(ticket: Ticket, category: string, description: string, address: string, latitude: number | null, longitude: number | null) {
  if (['Resolved', 'Verified', 'Closed'].includes(ticket.status)) return false;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((word) => word.length > 3);
  const reportWords = new Set(normalize(description));
  const ticketWords = new Set(normalize(ticket.description));
  const overlap = [...reportWords].filter((word) => ticketWords.has(word)).length / Math.max(1, Math.min(reportWords.size, ticketWords.size));
  const sameCategory = ticket.category === category;
  const normalizedAddress = address.trim().toLowerCase();
  const sameAddress = normalizedAddress.length > 5 && (ticket.location.toLowerCase().includes(normalizedAddress) || normalizedAddress.includes(ticket.location.toLowerCase()));
  const distanceKm = latitude !== null && longitude !== null
    ? 6371 * 2 * Math.asin(Math.sqrt(Math.sin((latitude - ticket.latitude) * Math.PI / 360) ** 2 + Math.cos(latitude * Math.PI / 180) * Math.cos(ticket.latitude * Math.PI / 180) * Math.sin((longitude - ticket.longitude) * Math.PI / 360) ** 2))
    : Infinity;
  return (sameCategory && sameAddress) || (sameCategory && distanceKm <= 0.5) || (overlap >= 0.45 && (sameAddress || distanceKm <= 0.5));
}

function ReportModal({ tickets, onClose, onCreated, notify, session }: { tickets: Ticket[]; onClose: () => void; onCreated: (ticket: Ticket) => void; notify: (message: string) => void; session: { user: { id: string; email?: string; user_metadata?: Record<string, string> } } | null }) {
  const [category, setCategory] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [contact, setContact] = useState(session?.user.user_metadata?.full_name || '');
  const [email, setEmail] = useState(session?.user.email || '');
  const [phone, setPhone] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState<Ticket | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [transformerId, setTransformerId] = useState('');
  const [transformerLocation, setTransformerLocation] = useState('');
  const [transformerRating, setTransformerRating] = useState('');
  const [polePlatform, setPolePlatform] = useState('');
  const [visibleDamage, setVisibleDamage] = useState('');
  const [oilLeakage, setOilLeakage] = useState(false);
  const [fireOrBurning, setFireOrBurning] = useState(false);
  const [noiseOverheating, setNoiseOverheating] = useState('');
  const [phaseInfo, setPhaseInfo] = useState('');
  const possibleDuplicates = tickets.filter((ticket) => isNearDuplicate(ticket, category, description, address, latitude, longitude)).slice(0, 3);

  const classify = () => {
    const text = `${description} ${category}`.toLowerCase();
    const largeOutage = /\b(?:[5-9]\d|[1-9]\d{2,})\s*(?:customers|homes|households)\b/i.test(text);
    const guess = text.includes('transformer') || text.includes('oil') || text.includes('overheat') ? 'Damaged Transformer'
      : text.includes('substation') || text.includes('feeder') ? 'Substation Fault'
        : text.includes('high tension') || text.includes('ht fault') || text.includes('conductor') ? 'HT Fault'
          : text.includes('outage') || text.includes('no power') ? 'Power Outage'
            : text.includes('cable') || text.includes('wire') ? 'Damaged Cable'
              : text.includes('pole') ? 'Broken/Damaged Pole' : category || 'LV Fault';
    const suggestedPriority = guess === 'HT Fault' || (guess === 'Substation Fault' && /failure|trip|bang|outage|major|critical/i.test(text)) || (guess === 'Damaged Transformer' && /fire|burn|smok/i.test(text)) || /live wire|exposed|sparking|many customers|multiple streets|large number/i.test(text) || largeOutage ? 'Critical' : 'Medium';
    setAiSuggestion(`Suggested: ${guess} · ${suggestedPriority} priority. Please review and confirm — no automatic dispatch or closure.`);
    if (!category) setCategory(guess);
  };

  const locate = () => {
    if (!navigator.geolocation) { notify('Location services are not supported by this browser.'); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setAddress((current) => current || `${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)}`); },
      (error) => notify(`Unable to get location: ${error.message}`),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!category || !districtName || description.trim().length < 10 || !address.trim() || !contact.trim() || (!email.trim() && !phone.trim())) {
      notify('Complete the required fields, including a district and a phone number or email. Description must be at least 10 characters.');
      return;
    }
    setSubmitting(true);
    if (file && file.size > 20 * 1024 * 1024) { setSubmitting(false); notify('Files must be 20 MB or smaller.'); return; }
    const largeOutage = /\b(?:[5-9]\d|[1-9]\d{2,})\s*(?:customers|homes|households)\b/i.test(description);
    const critical = category === 'HT Fault'
      || (category === 'Substation Fault' && /failure|trip|bang|outage|major|critical/i.test(description))
      || (category === 'Damaged Transformer' && (fireOrBurning || /fire|burn|smok/i.test(description)))
      || /live wire|exposed|sparking|many customers|multiple streets|large number/i.test(description)
      || largeOutage;
    const priority: Priority = critical ? 'Critical' : 'Medium';
    const now = new Date();
    const localTicket: Ticket = {
      id: `FLT-${now.getFullYear()}-${String(Math.floor(843 + Math.random() * 9000)).padStart(4, '0')}`,
      category, description: description.trim(), location: address.trim(), area: districtName, districtName, priority, status: 'New',
      reporter: contact.trim(), technician: 'Unassigned', time: 'Just now', latitude: latitude ?? 5.59, longitude: longitude ?? -0.19,
    };
    if (supabase && session) {
      const { data: categoryRow, error: categoryError } = await supabase.from('fault_categories').select('id').eq('name', category).single();
      if (categoryError) { setSubmitting(false); notify(`Unable to find fault category: ${categoryError.message}`); return; }
      let transformerUuid: string | null = null;
      if (transformerId.trim()) {
        const { data: transformerRow, error: transformerError } = await supabase.from('transformers').select('id').eq('asset_code', transformerId.trim()).maybeSingle();
        if (transformerError) { setSubmitting(false); notify(`Unable to find transformer: ${transformerError.message}`); return; }
        transformerUuid = transformerRow?.id || null;
      }
      const { data, error } = await supabase.from('tickets').insert({
        reporter_id: session.user.id, reporter_email: email.trim() || session.user.email || null, category_id: categoryRow.id, description: localTicket.description,
        address: localTicket.location, district_name: districtName, latitude, longitude, priority, status: 'New', reporter_name: contact.trim(), reporter_phone: phone || null,
        reported_at: now.toISOString(), transformer_id: transformerUuid, transformer_reported_id: transformerId.trim() || null, transformer_reported_location: transformerLocation || null,
        transformer_rating_at_report: transformerRating || null, transformer_pole_platform_info: polePlatform || null,
        transformer_visible_damage: visibleDamage || null, transformer_oil_leakage: oilLeakage, transformer_fire_or_burning: fireOrBurning,
        transformer_noise_or_overheating: noiseOverheating || null, transformer_phase_info: phaseInfo || null,
      }).select('id,ticket_code').single();
      if (error) { setSubmitting(false); notify(`Unable to submit fault report: ${error.message}`); return; }
      localTicket.id = data.ticket_code;
      if (file) {
        const path = `${session.user.id}/${data.id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: uploadError } = await supabase.storage.from('ticket-attachments').upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) notify(`Ticket submitted, but attachment upload failed: ${uploadError.message}`);
        else {
          const { error: attachmentError } = await supabase.from('ticket_attachments').insert({ ticket_id: data.id, storage_path: path, file_name: file.name, mime_type: file.type, uploaded_by: session.user.id });
          if (attachmentError) notify(`Ticket submitted, but attachment record failed: ${attachmentError.message}`);
        }
      }
    }
    setSubmitting(false);
    onCreated(localTicket);
    setComplete(localTicket);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`report-modal ${complete ? 'success-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="report-title">
        <button className="modal-close icon-btn" onClick={onClose} aria-label="Close"><X size={19} /></button>
        {complete ? <div className="report-success">
          <div className="success-check"><Check size={27} /></div>
          <div className="eyebrow">REPORT RECEIVED</div>
          <h2>Fault reported successfully</h2>
          <p>Our operations team has been notified. Keep your ticket ID to follow up on this report.</p>
          <div className="success-ticket"><span>YOUR TICKET ID</span><strong>{complete.id}</strong><div><span>{complete.category}</span><span><MapPin size={13} />{complete.location}</span></div></div>
          <div className="success-details"><div><span>Priority</span><PriorityBadge priority={complete.priority} /></div><div><span>Current status</span><StatusBadge status={complete.status} /></div><div><span>Date & time</span><strong>{new Date().toLocaleString()}</strong></div></div>
          <button className="button button-primary success-done" onClick={onClose}>Done <Check size={15} /></button>
          <small className="safety-small"><ShieldCheck size={13} /> For immediate danger, stay clear of electrical equipment and contact emergency services.</small>
        </div> : <>
          <div className="modal-header"><div className="report-icon"><Siren size={19} /></div><div><div className="eyebrow">NEW FAULT REPORT</div><h2 id="report-title">Report a fault</h2><p>Tell us what happened and our team will take it from here.</p></div></div>
          <form onSubmit={submit}>
            <div className="form-grid">
              <label className="form-field full-field">Fault type <span className="required">*</span><select value={category} onChange={(event) => setCategory(event.target.value)} required><option value="">Select a fault category</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label className="form-field full-field">District <span className="required">*</span><select value={districtName} onChange={(event) => setDistrictName(event.target.value)} required><option value="" disabled>Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
              {category === 'Damaged Transformer' && <div className="transformer-fields full-field">
                <div className="eyebrow">TRANSFORMER DETAILS</div>
                <div className="form-grid">
                  <label className="form-field">Transformer ID<input value={transformerId} onChange={(event) => setTransformerId(event.target.value)} placeholder="e.g. TR-AC-042" /></label>
                  <label className="form-field">Transformer location<input value={transformerLocation} onChange={(event) => setTransformerLocation(event.target.value)} placeholder="Location / landmark" /></label>
                  <label className="form-field">Transformer rating<input value={transformerRating} onChange={(event) => setTransformerRating(event.target.value)} placeholder="e.g. 500 kVA" /></label>
                  <label className="form-field">Pole / platform information<input value={polePlatform} onChange={(event) => setPolePlatform(event.target.value)} placeholder="e.g. pole mounted" /></label>
                  <label className="form-field">Visible damage<input value={visibleDamage} onChange={(event) => setVisibleDamage(event.target.value)} placeholder="Describe visible damage" /></label>
                  <label className="form-field">Phase information<input value={phaseInfo} onChange={(event) => setPhaseInfo(event.target.value)} placeholder="If known" /></label>
                  <label className="form-field full-field">Noise / overheating<textarea value={noiseOverheating} onChange={(event) => setNoiseOverheating(event.target.value)} placeholder="Describe unusual noise or overheating" rows={2} /></label>
                  <div className="transformer-checks full-field"><label><input type="checkbox" checked={oilLeakage} onChange={(event) => setOilLeakage(event.target.checked)} /> Oil leakage visible</label><label><input type="checkbox" checked={fireOrBurning} onChange={(event) => setFireOrBurning(event.target.checked)} /> Fire / burning / smoke</label></div>
                </div>
              </div>}
              <label className="form-field full-field">Describe the problem <span className="required">*</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What happened? Is there visible damage, smoke, or a power outage?" minLength={10} required rows={3} /></label>
              <button type="button" className="ai-classify" onClick={classify} disabled={!description.trim()}><Sparkles size={14} /> Suggest category & priority</button>
              {aiSuggestion && <div className="ai-suggestion"><Sparkles size={15} /><span>{aiSuggestion}</span></div>}
              {possibleDuplicates.length > 0 && <div className="duplicate-warning full-field"><AlertTriangle size={16} /><div><strong>Possible nearby open reports</strong><span>Check these tickets before submitting another report:</span>{possibleDuplicates.map((ticket) => <span className="duplicate-item" key={ticket.id}><b>{ticket.id}</b> · {ticket.category} · {ticket.location} · {ticket.status}</span>)}</div></div>}
              <label className="form-field full-field">Location / address <span className="required">*</span><div className="location-input"><MapPin size={16} /><input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Street, landmark or neighborhood" required /><button type="button" onClick={locate}><LocateFixed size={14} /> Use GPS</button></div>{latitude !== null && longitude !== null && <small className="gps-confirm"><CheckCircle2 size={12} /> GPS coordinates attached</small>}</label>
              <label className="form-field">Your name <span className="required">*</span><input value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Full name" required /></label>
              <label className="form-field">Email address<input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" type="email" /></label>
              <label className="form-field">Phone number<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+233 20 000 0000" type="tel" /></label>
              <div className="form-field full-field"><span>Photos or video <small className="optional">(optional)</small></span><label className="upload-field"><input type="file" accept="image/*,video/*" capture="environment" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /><Camera size={18} /><span>{file ? file.name : 'Add a photo or video'}<small>PNG, JPG or MP4 · Max 20 MB</small></span><span className="upload-action"><Plus size={15} /> Browse</span></label></div>
            </div>
            <div className="electrical-warning"><AlertTriangle size={16} /><span><strong>Electrical safety:</strong> Stay clear of exposed wires or damaged equipment. Do not attempt repairs.</span></div>
            <div className="modal-actions"><span><LockKeyhole size={13} /> Your contact details are kept private.</span><button type="submit" className="button button-primary" disabled={submitting}>{submitting ? <><RefreshCw size={15} className="spin" /> Submitting…</> : <>Submit report <ArrowUpRight size={15} /></>}</button></div>
          </form>
        </>}
      </div>
    </div>
  );
}

function TicketDrawer({ ticket, role, notify, onClose, onUpdate, onAssign, onPriorityChange, onSaveWork, onEdit, onArchive }: {
  ticket: Ticket;
  role: string;
  notify: (message: string) => void;
  onClose: () => void;
  onUpdate: (ticket: Ticket, status: TicketStatus) => Promise<void>;
  onAssign: (ticket: Ticket, technician: string) => Promise<void>;
  onPriorityChange: (ticket: Ticket, priority: Priority) => Promise<void>;
  onSaveWork: (ticket: Ticket, notes: string, materials: string, resolution: string) => Promise<void>;
  onEdit: (ticket: Ticket, details: TicketEdit) => Promise<boolean>;
  onArchive: (ticket: Ticket, archived: boolean) => Promise<boolean>;
}) {
  const [showSafety, setShowSafety] = useState(false);
  const [safetyConfirmed, setSafetyConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<TicketEdit>({
    category: ticket.category,
    description: ticket.description,
    location: ticket.location,
    area: ticket.districtName || '',
    reporter: ticket.reporter,
    reporterPhone: ticket.reporterPhone || '',
    reporterEmail: ticket.reporterEmail || '',
  });
  const [notes, setNotes] = useState(ticket.notes || '');
  const [materials, setMaterials] = useState(ticket.materialsUsed || '');
  const [resolution, setResolution] = useState(ticket.resolution || '');
  const [suggestedResponse, setSuggestedResponse] = useState(`We’ve received your report (${ticket.id}) and our team is reviewing it. Current status: ${ticket.status}.`);
  const [history, setHistory] = useState<{ from_status: string | null; to_status: string; created_at: string; note: string | null }[]>([]);
  useEffect(() => {
    setEditing(false);
    setEditDraft({
      category: ticket.category,
      description: ticket.description,
      location: ticket.location,
      area: ticket.districtName || '',
      reporter: ticket.reporter,
      reporterPhone: ticket.reporterPhone || '',
      reporterEmail: ticket.reporterEmail || '',
    });
    setNotes(ticket.notes || '');
    setMaterials(ticket.materialsUsed || '');
    setResolution(ticket.resolution || '');
  }, [ticket.id]);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    const loadHistory = async () => {
      const { data: row, error: ticketError } = await client.from('tickets').select('id').eq('ticket_code', ticket.id).single();
      if (!active) return;
      if (ticketError) { notify(`Unable to load ticket history: ${ticketError.message}`); return; }
      const { data, error } = await client.from('ticket_status_history').select('from_status,to_status,created_at,note').eq('ticket_id', row.id).order('created_at', { ascending: true });
      if (!active) return;
      if (error) notify(`Unable to load ticket history: ${error.message}`);
      else if (data) setHistory(data);
    };
    void loadHistory();
    return () => { active = false; };
  }, [ticket.id, notify]);
  useEffect(() => {
    setSuggestedResponse(`We’ve received your report (${ticket.id}) and our team is reviewing it. Current status: ${ticket.status}.`);
  }, [ticket.id, ticket.status]);
  const nextStatus: Record<string, TicketStatus> = {
    New: 'Acknowledged', Acknowledged: 'Assigned', Assigned: 'In Progress',
    'In Progress': 'Awaiting Materials', 'Awaiting Materials': 'Resolved',
    Resolved: 'Verified', Verified: 'Closed', Closed: 'Reopened', Reopened: 'Assigned',
  };
  const isAdministrator = role === 'administrator';
  const isArchived = Boolean(ticket.archivedAt);
  const canManage = !isArchived && (isAdministrator || role === 'supervisor');
  const canWork = !isArchived && (canManage || role === 'technician');
  const targetStatus = nextStatus[ticket.status] || 'Assigned';
  const saveWork = async () => {
    setBusy(true);
    await onSaveWork(ticket, notes, materials, resolution);
    setBusy(false);
  };
  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const saved = await onEdit(ticket, editDraft);
    setBusy(false);
    if (saved) setEditing(false);
  };
  const changeArchiveState = async () => {
    const message = isArchived
      ? `Restore ticket ${ticket.id} to active ticket lists?`
      : `Archive ticket ${ticket.id}? It will be hidden from operational lists but its history will be retained.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    await onArchive(ticket, !isArchived);
    setBusy(false);
  };
  const beginEdit = async () => {
    if (!isAdministrator) return;
    setBusy(true);
    if (supabase) {
      const { data, error } = await supabase.from('tickets')
        .select('reporter_phone,reporter_email')
        .eq('ticket_code', ticket.id)
        .single();
      if (error) {
        notify(`Unable to load reporter contact details: ${error.message}`);
        setBusy(false);
        return;
      }
      setEditDraft((current) => ({
        ...current,
        reporterPhone: data.reporter_phone || '',
        reporterEmail: data.reporter_email || '',
      }));
    }
    setEditing(true);
    setBusy(false);
  };
  const update = async (status: TicketStatus) => {
    setBusy(true);
    await onUpdate(ticket, status);
    setBusy(false);
  };
  const requestAdvance = () => {
    if (targetStatus === 'In Progress') {
      setSafetyConfirmed(false);
      setShowSafety(true);
    } else {
      void update(targetStatus);
    }
  };
  const descriptionSummary = ticket.description.length > 120
    ? `${ticket.description.slice(0, 117).replace(/\s+\S*$/, '')}…`
    : ticket.description;
  return (
    <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="ticket-drawer">
        <div className="drawer-header">
          <div><span className="eyebrow">FAULT TICKET</span><div className="drawer-title"><h2>{ticket.id}</h2><button className="icon-btn" aria-label="Copy ticket ID" onClick={() => { void navigator.clipboard.writeText(ticket.id); }}><FileText size={15} /></button></div></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close ticket"><X size={19} /></button>
        </div>
        <div className="drawer-body">
          <div className="drawer-badges"><PriorityBadge priority={ticket.priority} /><StatusBadge status={ticket.status} />{isArchived && <span className="archived-badge">Archived</span>}</div>
          {isAdministrator && <div className="drawer-admin-actions">
            <button type="button" className="button button-outline compact" disabled={busy} onClick={() => { if (editing) setEditing(false); else void beginEdit(); }}>{editing ? <X size={14} /> : <Pencil size={14} />}{editing ? 'Cancel edit' : 'Edit report'}</button>
            <button type="button" className="button button-outline compact" disabled={busy} onClick={() => void changeArchiveState()}>{isArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}{isArchived ? 'Restore ticket' : 'Archive ticket'}</button>
          </div>}
          {editing ? <form className="drawer-edit-form" onSubmit={(event) => { void saveEdit(event); }}>
            <label className="form-field">Fault type<select value={editDraft.category} onChange={(event) => setEditDraft({ ...editDraft, category: event.target.value })} required>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            <label className="form-field">District<select value={editDraft.area} onChange={(event) => setEditDraft({ ...editDraft, area: event.target.value })}><option value="">Keep current area / no district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
            <label className="form-field">Problem description<textarea value={editDraft.description} onChange={(event) => setEditDraft({ ...editDraft, description: event.target.value })} minLength={10} required rows={4} /></label>
            <label className="form-field">Location / address<input value={editDraft.location} onChange={(event) => setEditDraft({ ...editDraft, location: event.target.value })} required /></label>
            <label className="form-field">Reporter name<input value={editDraft.reporter} onChange={(event) => setEditDraft({ ...editDraft, reporter: event.target.value })} required /></label>
            <label className="form-field">Reporter email<input type="email" value={editDraft.reporterEmail} onChange={(event) => setEditDraft({ ...editDraft, reporterEmail: event.target.value })} /></label>
            <label className="form-field">Reporter phone<input type="tel" value={editDraft.reporterPhone} onChange={(event) => setEditDraft({ ...editDraft, reporterPhone: event.target.value })} /></label>
            <div className="drawer-edit-actions"><button type="button" className="button button-outline compact" disabled={busy} onClick={() => setEditing(false)}>Cancel</button><button type="submit" className="button button-primary compact" disabled={busy}>{busy ? <RefreshCw size={14} className="spin" /> : <Save size={14} />} Save changes</button></div>
          </form> : <>
            <h3>{ticket.category}</h3>
            <p className="drawer-description">{ticket.description}</p>
          </>}
          {canManage && <label className="priority-control">Change priority<select value={ticket.priority} onChange={(event) => { const value = event.target.value; if (value === 'Critical' || value === 'High' || value === 'Medium' || value === 'Low') void onPriorityChange(ticket, value); }}><option>Critical</option><option>High</option><option>Medium</option><option>Low</option></select></label>}
          <div className="ai-summary"><div><Sparkles size={14} /><strong>AI supervisor summary</strong></div><p>{ticket.category} reported at {ticket.location}. {descriptionSummary}</p><label>Suggested reporter response<textarea value={suggestedResponse} onChange={(event) => setSuggestedResponse(event.target.value)} disabled={!canManage} rows={2} /></label>{canManage && <button className="copy-response" onClick={() => { void navigator.clipboard.writeText(suggestedResponse); notify('Suggested response copied.'); }}>Copy response</button>}</div>
          <div className="drawer-section">
            <h4>FAULT LOCATION</h4>
            <div className="drawer-location"><MapPin size={16} /><div><strong>{ticket.location}</strong><span>{ticket.area} · {ticket.latitude.toFixed(4)}, {ticket.longitude.toFixed(4)}</span></div></div>
            <button className="directions-button" onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${ticket.latitude},${ticket.longitude}`, '_blank', 'noopener,noreferrer')}><MapIcon size={15} /> Open directions <ArrowUpRight size={13} /></button>
          </div>
          <div className="drawer-section">
            <h4>REPORTER</h4>
            <div className="reporter-row"><div className="profile-pic reporter-pic">{ticket.reporter.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div><strong>{ticket.reporter}</strong><span>Customer · Reported {ticket.time}</span></div></div>
          </div>
          <div className="drawer-section">
            <h4>ASSIGNMENT</h4>
            <label className="assign-select">Assigned technician<select value={ticket.technician} disabled={!canManage} onChange={(event) => { void onAssign(ticket, event.target.value); }}><option>Unassigned</option>{technicians.map((name) => <option key={name}>{name}</option>)}</select><ChevronDown size={14} /></label>
            <div className="safety-warning"><ShieldCheck size={17} /><div><strong>Electrical safety warning</strong><span>Only authorized personnel may work on equipment. Confirm isolation, testing, PPE and utility safety procedures before starting.</span></div></div>
          </div>
          <div className="drawer-section">
            <h4>ACTIVITY HISTORY</h4>
            <div className="timeline">{history.length > 0 ? history.map((entry) => <div className="timeline-item" key={`${entry.created_at}-${entry.to_status}`}><i className={entry.to_status === ticket.status ? 'timeline-blue' : 'timeline-gray'} /><div><strong>{entry.from_status ? `${entry.from_status} → ${entry.to_status}` : `Ticket reported · ${entry.to_status}`}</strong><span>{new Date(entry.created_at).toLocaleString()}{entry.note ? ` · ${entry.note}` : ''}</span></div></div>) : <><div className="timeline-item"><i className="timeline-blue" /><div><strong>Fault reported</strong><span>{ticket.time} · {ticket.reporter}</span></div></div><div className="timeline-item"><i className="timeline-gray" /><div><strong>Status: {ticket.status}</strong><span>Current status</span></div></div></>}</div>
          </div>
          <div className="drawer-section notes-section">
            <h4>TECHNICIAN NOTES</h4>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add inspection notes or repair details..." disabled={!canWork} />
            <label className="work-field">Materials used<textarea value={materials} onChange={(event) => setMaterials(event.target.value)} placeholder="List materials and quantities..." rows={2} disabled={!canWork} /></label>
            <label className="work-field">Repair / resolution details<textarea value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="Record repair work or resolution..." rows={2} disabled={!canWork} /></label>
            {canWork && <button className="button button-outline compact" disabled={busy} onClick={() => void saveWork()}><Check size={14} /> Save work details</button>}
            <button className="button button-outline compact" disabled={!canWork} onClick={() => notify('Use the report form to attach photos to this ticket.')}><Paperclip size={14} /> Add photo / attachment</button>
          </div>
        </div>
        {canWork && <div className="drawer-footer">
          {canManage && <button className="button button-outline" onClick={() => { setSafetyConfirmed(false); setShowSafety(true); }}><ShieldCheck size={15} /> Safety checklist</button>}
          {!(role === 'technician' && targetStatus === 'Closed') && <button className="button button-primary" disabled={busy} onClick={requestAdvance}>{busy ? <RefreshCw size={15} className="spin" /> : <>Move to {targetStatus} <ArrowUpRight size={14} /></>}</button>}
        </div>}
        {showSafety && <div className="safety-overlay"><div className="safety-dialog">
          <button className="icon-btn" onClick={() => setShowSafety(false)} aria-label="Close safety warning"><X size={18} /></button>
          <div className="safety-big-icon"><AlertTriangle size={24} /></div><div className="eyebrow">BEFORE WORK BEGINS</div><h3>Electrical safety warning</h3>
          <p>Do not work on electrical equipment unless you are authorized and the required isolation, testing, PPE, and utility safety procedures have been completed.</p>
          <label><input type="checkbox" checked={safetyConfirmed} onChange={(event) => setSafetyConfirmed(event.target.checked)} /> I have reviewed the safety requirements</label>
          <button className="button button-primary" disabled={!safetyConfirmed || busy} onClick={() => { setShowSafety(false); void update(targetStatus); }}>Acknowledge & continue</button>
        </div></div>}
      </aside>
    </div>
  );
}

function ProfileCompletionScreen({ profile, onComplete, onSignOut }: { profile: UserProfile; onComplete: (details: UserProfile & { password: string }) => Promise<string | null>; onSignOut: () => void }) {
  const [details, setDetails] = useState(profile);
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== passwordConfirmation) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    const result = await onComplete({ ...details, password });
    if (result) setError(result);
    setBusy(false);
  };

  return <div className="auth-page">
    <div className="auth-art">
      <div className="auth-art-grid" />
      <div className="brand auth-brand"><BrandContent /></div>
      <div className="auth-message"><div className="eyebrow"><span className="live-dot" /> ELECTRICITY COMPANY OF GHANA</div><h1>One last step<br />to get started.</h1><p>Update your initial password and complete your staff profile before entering the workspace.</p></div>
      <div className="auth-art-footer"><ShieldCheck size={15} /> Secure operations workspace</div>
    </div>
    <div className="auth-form-side"><form className="auth-form profile-completion-form" onSubmit={submit}>
      <div className="auth-icon"><ShieldCheck size={21} /></div>
      <div className="eyebrow">FIRST SIGN-IN SETUP</div>
      <h2>Finish your registration</h2>
      <p>Set a new password and confirm your staff details.</p>
      {error && <div className="auth-error"><AlertTriangle size={15} />{error}</div>}
      <label>Username (work email)<input type="email" value={details.email} disabled /></label>
      <label>Full name<input autoComplete="name" value={details.full_name} onChange={(event) => setDetails({ ...details, full_name: event.target.value })} required minLength={2} /></label>
      <div className="access-form-grid">
        <label>Staff ID<input value={details.staff_id} onChange={(event) => setDetails({ ...details, staff_id: event.target.value })} required minLength={2} /></label>
        <label>District name<select value={details.district_name} onChange={(event) => setDetails({ ...details, district_name: event.target.value })} required><option value="" disabled>Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
        <label>Phone number<input type="tel" autoComplete="tel" value={details.phone} onChange={(event) => setDetails({ ...details, phone: event.target.value })} required minLength={7} /></label>
        <label>Designation<input value={details.designation} onChange={(event) => setDetails({ ...details, designation: event.target.value })} required minLength={2} /></label>
      </div>
      <label>New password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={10} /></label>
      <label>Confirm new password<input type="password" autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} required minLength={10} /></label>
      <button type="submit" className="button button-primary auth-submit" disabled={busy}>{busy ? 'Saving…' : <>Complete registration <ArrowUpRight size={15} /></>}</button>
      <div className="auth-security"><LockKeyhole size={14} /> Your initial password will no longer work after this step.</div>
    </form><div className="auth-help"><button type="button" onClick={onSignOut}>Sign out</button> if you need to finish later</div></div>
  </div>;
}

function PasswordRecoveryScreen({ onComplete, onCancel }: { onComplete: (password: string) => Promise<string | null>; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== passwordConfirmation) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await onComplete(password);
      if (result) setError(result);
    } catch (resetError) {
      setError(`Unable to update password: ${resetError instanceof Error ? resetError.message : 'Please try again.'}`);
    } finally {
      setBusy(false);
    }
  };

  return <div className="auth-page">
    <div className="auth-art">
      <div className="auth-art-grid" />
      <div className="brand auth-brand"><BrandContent /></div>
      <div className="auth-message"><div className="eyebrow"><span className="live-dot" /> ELECTRICITY COMPANY OF GHANA</div><h1>Secure your<br />workspace access.</h1><p>Choose a new password to finish resetting your Eastern Operation FaultHub account.</p></div>
      <div className="auth-art-footer"><ShieldCheck size={15} /> Secure operations workspace</div>
    </div>
    <div className="auth-form-side">
      <form className="auth-form" onSubmit={submit}>
        <div className="auth-icon"><LockKeyhole size={21} /></div>
        <div className="eyebrow">PASSWORD RESET</div>
        <h2>Choose a new password</h2>
        <p>Use at least 10 characters and enter it twice to confirm.</p>
        {error && <div className="auth-error" role="alert"><AlertTriangle size={15} />{error}</div>}
        <label>New password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={10} /></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} required minLength={10} /></label>
        <button type="submit" className="button button-primary auth-submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
      <div className="auth-help"><button type="button" onClick={onCancel}>Cancel and return to sign in</button></div>
    </div>
  </div>;
}

function AuthScreen({ error, onSignedIn }: { error: string; onSignedIn: (session: { user: { id: string; email?: string; user_metadata?: Record<string, string> } }) => void }) {
  const [passwordResetMode, setPasswordResetMode] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(error);
  const authenticate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) {
      setMessage('Connect Supabase to authenticate.');
      return;
    }
    setBusy(true);
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) setMessage(authError.message);
    else if (data.session) onSignedIn(data.session as unknown as { user: { id: string; email?: string; user_metadata?: Record<string, string> } });
    setBusy(false);
  };
  const requestPasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) {
      setMessage('Connect Supabase to reset your password.');
      return;
    }
    const resetEmail = email.trim();
    if (!resetEmail) {
      setMessage('Enter your work email to request a password reset.');
      return;
    }
    setBusy(true);
    setMessage('');
    setResetEmailSent(false);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(resetEmail, {
        redirectTo: window.location.origin,
      });
      if (resetError) setMessage(`Unable to send password reset email: ${resetError.message}`);
      else setResetEmailSent(true);
    } catch (resetError) {
      setMessage(`Unable to send password reset email: ${resetError instanceof Error ? resetError.message : 'Please try again.'}`);
    } finally {
      setBusy(false);
    }
  };
  const signInWithMicrosoft = async () => {
    if (!supabase) {
      setMessage('Connect Supabase and configure the Microsoft Azure provider to use Microsoft sign-in.');
      return;
    }
    setBusy(true);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: { redirectTo: window.location.origin, scopes: 'email' },
    });
    if (oauthError) {
      setMessage(`Microsoft sign-in failed: ${oauthError.message}`);
      setBusy(false);
    }
  };
  return (
    <div className="auth-page">
      <div className="auth-art">
        <div className="auth-art-grid" />
        <div className="brand auth-brand"><BrandContent /></div>
        <div className="auth-message"><div className="eyebrow"><span className="live-dot" /> ELECTRICITY COMPANY OF GHANA</div><h1>Keep the power<br />moving forward.</h1><p>One workspace for every fault, every field team, and every community you serve.</p><div className="auth-art-stats"><div><strong>98.4%</strong><span>grid availability</span></div><div><strong>24 min</strong><span>avg. response time</span></div></div></div>
        <div className="auth-art-footer"><ShieldCheck size={15} /> Secure operations workspace</div>
      </div>
      <div className="auth-form-side">
        <form className="auth-form" onSubmit={passwordResetMode ? requestPasswordReset : authenticate}>
          <div className="auth-icon"><LockKeyhole size={21} /></div>
          <div className="eyebrow">{passwordResetMode ? 'PASSWORD RESET' : 'WELCOME BACK'}</div>
          <h2>{passwordResetMode ? 'Reset your password' : 'Sign in to your workspace'}</h2>
          <p>{passwordResetMode ? 'Enter your work email and we’ll send a secure reset link.' : 'Enter the username and password provided by your administrator.'}</p>
          {message && <div className="auth-error"><AlertTriangle size={15} />{message}</div>}
          {passwordResetMode ? <>
            <label>Work email<input autoComplete="email" type="email" placeholder="you@utility.com" value={email} onChange={(event) => { setEmail(event.target.value); setResetEmailSent(false); }} required /></label>
            {resetEmailSent && <div className="auth-success-message" role="status">If an account exists for that email, a reset link has been sent. Check your inbox and spam folder.</div>}
            <button type="submit" className="button button-primary auth-submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </> : <>
            <button type="button" className="microsoft-button" disabled={busy} onClick={() => { void signInWithMicrosoft(); }}><span className="microsoft-mark"><i /><i /><i /><i /></span>Continue with Microsoft</button>
            <div className="auth-separator"><span>OR SIGN IN WITH EMAIL</span></div>
            <label>Username (work email)<input autoComplete="username" type="email" placeholder="you@utility.com" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <label>Password<div className="password-field"><input autoComplete="current-password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" className="icon-btn" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            <div className="auth-options"><label><input type="checkbox" defaultChecked /> Remember me</label><button type="button" onClick={() => { setPasswordResetMode(true); setResetEmailSent(false); setMessage(''); }}>Forgot password?</button></div>
            <button type="submit" className="button button-primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : <>Sign in <ArrowUpRight size={15} /></>}</button>
            <div className="auth-separator"><span>SECURE ACCESS</span></div>
            <div className="auth-security"><ShieldCheck size={15} /> Protected by Supabase authentication and role-based access</div>
          </>}
        </form>
        <div className="auth-help">{passwordResetMode ? <button onClick={() => { setPasswordResetMode(false); setResetEmailSent(false); setMessage(''); }}>Back to sign in</button> : 'Need access? Contact your workspace administrator to create an account.'}</div>
      </div>
    </div>
  );
}

export default App;
