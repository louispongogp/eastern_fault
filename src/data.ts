export type TicketStatus =
  | 'New'
  | 'Acknowledged'
  | 'Assigned'
  | 'In Progress'
  | 'Awaiting Materials'
  | 'Resolved'
  | 'Verified'
  | 'Closed'
  | 'Reopened';

export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';

export interface Ticket {
  id: string;
  category: string;
  description: string;
  location: string;
  area: string;
  priority: Priority;
  status: TicketStatus;
  reporter: string;
  technician: string;
  time: string;
  latitude: number;
  longitude: number;
  transformer?: string;
  feeder?: string;
  notes?: string;
  materialsUsed?: string;
  resolution?: string;
  resolvedAt?: string;
  reporterPhone?: string;
  reporterEmail?: string;
  districtName?: string;
  archivedAt?: string;
}

export const categories = [
  'Substation Fault',
  'LV Fault',
  'HT Fault',
  'Damaged Transformer',
  'Power Outage',
  'Broken/Damaged Pole',
  'Damaged Cable',
  'Streetlight Fault',
  'Meter/Service Connection Fault',
  'Other',
];

export const technicians = [
  'Michael Chen',
  'James Okafor',
  'Aisha Bello',
  'Daniel Mensah',
  'Grace Nwosu',
  'Peter Mwangi',
  'Samuel Adeyemi',
  'Fatima Yusuf',
  'Joseph Kamau',
  'Ruth Eze',
];

export const demoTickets: Ticket[] = [
  { id: 'FLT-2026-0842', category: 'HT Fault', description: 'Conductor down across the access road, sparking reported by residents.', location: 'Ring Road, East Legon', area: 'Accra East', priority: 'Critical', status: 'Assigned', reporter: 'Kwame Asante', technician: 'Michael Chen', time: '8 min ago', latitude: 5.635, longitude: -0.164 },
  { id: 'FLT-2026-0841', category: 'Damaged Transformer', description: 'Transformer overheating with visible smoke near the distribution kiosk.', location: 'Market Street, Adabraka', area: 'Accra Central', priority: 'Critical', status: 'In Progress', reporter: 'Ama Owusu', technician: 'Aisha Bello', time: '24 min ago', latitude: 5.558, longitude: -0.205, transformer: 'TR-AC-042' },
  { id: 'FLT-2026-0840', category: 'Power Outage', description: 'Entire block without power since early morning.', location: 'Spintex Road, Baatsona', area: 'Tema West', priority: 'High', status: 'Acknowledged', reporter: 'Kofi Boateng', technician: 'Unassigned', time: '38 min ago', latitude: 5.624, longitude: -0.094 },
  { id: 'FLT-2026-0839', category: 'LV Fault', description: 'Low hanging cable touching tree branches above walkway.', location: 'Osu Oxford Street', area: 'Accra Central', priority: 'High', status: 'In Progress', reporter: 'Efua Sarpong', technician: 'James Okafor', time: '1 hr ago', latitude: 5.556, longitude: -0.182 },
  { id: 'FLT-2026-0838', category: 'Substation Fault', description: 'Loud bang at the substation followed by partial outage.', location: 'Dansoman Estate, Zone 2', area: 'Accra West', priority: 'Critical', status: 'Assigned', reporter: 'Kojo Asare', technician: 'Daniel Mensah', time: '1 hr ago', latitude: 5.536, longitude: -0.267 },
  { id: 'FLT-2026-0837', category: 'Broken/Damaged Pole', description: 'Concrete pole leaning dangerously after vehicle collision.', location: 'Madina Zongo Junction', area: 'Accra North', priority: 'High', status: 'New', reporter: 'Abena Frimpong', technician: 'Unassigned', time: '2 hrs ago', latitude: 5.677, longitude: -0.165 },
  { id: 'FLT-2026-0836', category: 'Streetlight Fault', description: 'Streetlights not working along the whole block.', location: 'Cantonments Road', area: 'Accra Central', priority: 'Low', status: 'Resolved', reporter: 'Nana Osei', technician: 'Grace Nwosu', time: '3 hrs ago', latitude: 5.574, longitude: -0.176 },
  { id: 'FLT-2026-0835', category: 'Damaged Cable', description: 'Cable insulation damaged and exposed near footpath.', location: 'Teshie First Junction', area: 'Tema West', priority: 'Critical', status: 'In Progress', reporter: 'Esi Addo', technician: 'Peter Mwangi', time: '3 hrs ago', latitude: 5.584, longitude: -0.107 },
  { id: 'FLT-2026-0834', category: 'Meter/Service Connection Fault', description: 'Meter sparking when switched on; service disconnected.', location: 'Achimota Mile 7', area: 'Accra North', priority: 'Medium', status: 'Acknowledged', reporter: 'Yaw Kusi', technician: 'Unassigned', time: '4 hrs ago', latitude: 5.626, longitude: -0.231 },
  { id: 'FLT-2026-0833', category: 'LV Fault', description: 'Intermittent power on one phase affecting nearby homes.', location: 'Nungua Main Road', area: 'Tema West', priority: 'Medium', status: 'Assigned', reporter: 'Adwoa Baah', technician: 'Samuel Adeyemi', time: '5 hrs ago', latitude: 5.593, longitude: -0.078 },
  { id: 'FLT-2026-0832', category: 'Power Outage', description: 'Power outage affecting several homes after heavy rain.', location: 'Haatso Atomic Road', area: 'Accra North', priority: 'High', status: 'Resolved', reporter: 'Yaa Mensimah', technician: 'Fatima Yusuf', time: 'Yesterday', latitude: 5.667, longitude: -0.198 },
  { id: 'FLT-2026-0831', category: 'Damaged Transformer', description: 'Unusual humming noise and oil around transformer base.', location: 'Kaneshie Market', area: 'Accra West', priority: 'High', status: 'Awaiting Materials', reporter: 'Nii Lante', technician: 'Joseph Kamau', time: 'Yesterday', latitude: 5.568, longitude: -0.235, transformer: 'TR-AC-019' },
  { id: 'FLT-2026-0830', category: 'Streetlight Fault', description: 'Two streetlights out beside school entrance.', location: 'Labone Crescent', area: 'Accra Central', priority: 'Low', status: 'Closed', reporter: 'Mansa Tetteh', technician: 'Ruth Eze', time: 'Yesterday', latitude: 5.565, longitude: -0.166 },
  { id: 'FLT-2026-0829', category: 'HT Fault', description: 'Repeated tripping on overhead line near the junction.', location: 'Amasaman Highway', area: 'Accra North', priority: 'High', status: 'Verified', reporter: 'Seth Nartey', technician: 'Michael Chen', time: 'Yesterday', latitude: 5.704, longitude: -0.3 },
  { id: 'FLT-2026-0828', category: 'Substation Fault', description: 'Feeder breaker tripped; several streets affected.', location: 'Tema Community 1', area: 'Tema West', priority: 'Critical', status: 'Resolved', reporter: 'Akosua Darko', technician: 'Aisha Bello', time: '2 days ago', latitude: 5.67, longitude: -0.017 },
  { id: 'FLT-2026-0827', category: 'Broken/Damaged Pole', description: 'Pole cracked at base, leaning into residential compound.', location: 'Dansoman Roundabout', area: 'Accra West', priority: 'Medium', status: 'Assigned', reporter: 'Felix Tawia', technician: 'James Okafor', time: '2 days ago', latitude: 5.538, longitude: -0.265 },
  { id: 'FLT-2026-0826', category: 'Damaged Cable', description: 'Cable insulation stripped by roadside excavation.', location: 'Tudu Bus Terminal', area: 'Accra Central', priority: 'High', status: 'In Progress', reporter: 'Nana Agyeman', technician: 'Daniel Mensah', time: '2 days ago', latitude: 5.549, longitude: -0.202 },
  { id: 'FLT-2026-0825', category: 'Meter/Service Connection Fault', description: 'Service wire disconnected from building.', location: 'Kwabenya Junction', area: 'Accra North', priority: 'Low', status: 'Closed', reporter: 'Mabel Gyan', technician: 'Grace Nwosu', time: '3 days ago', latitude: 5.702, longitude: -0.224 },
  { id: 'FLT-2026-0824', category: 'Power Outage', description: 'Localized outage impacting three apartments.', location: 'Airport Residential Area', area: 'Accra East', priority: 'Medium', status: 'Resolved', reporter: 'Richmond Ofori', technician: 'Peter Mwangi', time: '3 days ago', latitude: 5.608, longitude: -0.175 },
  { id: 'FLT-2026-0823', category: 'LV Fault', description: 'Voltage fluctuations and flickering lights on the street.', location: 'East Legon Hills', area: 'Accra East', priority: 'Medium', status: 'Acknowledged', reporter: 'Priscilla Awuah', technician: 'Unassigned', time: '4 days ago', latitude: 5.667, longitude: -0.113 },
];

export const categoryShort = (category: string) =>
  category.replace(' Fault', '').replace('Damaged ', '').replace('/Damaged', '');
