// Profile types, rating categories and type-specific fields. This is the single
// source of truth: the frontend loads it from GET /api/v1/meta, CSV import and
// validation use it on the server.

export const PROFILE_TYPES = {
  doctor: {
    label: 'Doctor', plural: 'Doctors', code: 'D', person: true,
    blurb: 'GPs and specialists',
    ratings: [
      ['overall', 'Overall experience'],
      ['knowledge', 'Level of knowledge'],
      ['explains', 'Explains medical condition'],
      ['listens', 'Listens and answers questions'],
      ['time', 'Spends appropriate time'],
      ['staff', 'Staff'],
      ['cleanliness', 'Cleanliness'],
      ['wait', 'Wait time'],
    ],
  },
  facility: {
    label: 'Medical facility', plural: 'Medical facilities', code: 'F', person: false,
    blurb: 'Hospitals, clinics and medical centres',
    ratings: [
      ['cleanliness', 'Cleanliness and comfort'],
      ['wait', 'Total wait time'],
      ['diagnosis', 'Accurate diagnosis'],
      ['knowledge', 'Doctor knowledge'],
      ['appointment', 'Ease of appointment'],
      ['staff', 'Courteous staff'],
      ['bedside', 'Bedside manner'],
      ['time', 'Spends time with me'],
      ['followup', 'Follows up after visit'],
    ],
  },
  alt_centre: {
    label: 'Alternative treatment centre', plural: 'Alternative treatment centres', code: 'A', person: false,
    blurb: 'Naturopathy, Ayurveda, acupuncture and wellness centres',
    ratings: null, // same as facility
  },
  alt_practitioner: {
    label: 'Alternative practitioner', plural: 'Alternative practitioners', code: 'd', person: true,
    blurb: 'Massage, chiropractic, herbal and holistic practitioners',
    ratings: null, // same as doctor
  },
  tourism: {
    label: 'Medical tourism', plural: 'Medical tourism providers', code: 'T', person: false,
    blurb: 'Hospitals and agents for treatment abroad',
    ratings: [
      ['outcome', 'Outcome of treatment'],
      ['care', 'Quality of care'],
      ['value', 'Value for money'],
      ['communication', 'Patient communication'],
      ['environment', 'Hospital / clinic environment'],
      ['recommend', 'Would recommend to a friend'],
    ],
  },
};
PROFILE_TYPES.alt_centre.ratings = PROFILE_TYPES.facility.ratings;
PROFILE_TYPES.alt_practitioner.ratings = PROFILE_TYPES.doctor.ratings;

export const TYPE_KEYS = Object.keys(PROFILE_TYPES);
export const LEGACY_CODES = { D: 'doctor', F: 'facility', M: 'facility', A: 'alt_centre', d: 'alt_practitioner', C: 'alt_practitioner', T: 'tourism' };

const personFields = [
  { key: 'languages', label: 'Languages spoken', kind: 'list' },
  { key: 'education', label: 'Education', kind: 'textarea' },
  { key: 'areas_of_expertise', label: 'Areas of expertise', kind: 'list' },
  { key: 'procedures_performed', label: 'Procedures performed', kind: 'list' },
  { key: 'awards', label: 'Awards and recognitions', kind: 'textarea' },
  { key: 'publications', label: 'Publications and research', kind: 'textarea' },
];

const orgFields = [
  { key: 'primary_services', label: 'Primary services', kind: 'text' },
  { key: 'additional_services', label: 'Additional services', kind: 'list' },
  { key: 'facility_type', label: 'Facility type', kind: 'lookup', group: 'facility_type' },
  { key: 'facilities', label: 'Facilities', kind: 'multi', group: 'facilities' },
  { key: 'facilities_other', label: 'Other facilities', kind: 'text' },
  { key: 'billing_options', label: 'Billing options', kind: 'multi', group: 'billing_options' },
  { key: 'appointments', label: 'Appointments', kind: 'multi', group: 'appointments' },
  { key: 'after_hours_details', label: 'After-hours arrangements', kind: 'textarea' },
  { key: 'after_hours_access', label: 'How patients access after-hours care', kind: 'textarea' },
  { key: 'telehealth_details', label: 'Telehealth details', kind: 'textarea' },
  { key: 'contact_name', label: 'Contact person', kind: 'text', private: true },
  { key: 'contact_phone', label: 'Contact phone', kind: 'text', private: true },
  { key: 'contact_email', label: 'Contact email', kind: 'text', private: true },
  { key: 'preferred_contact_method', label: 'Preferred contact method', kind: 'lookup', group: 'contact_method' },
  { key: 'awards', label: 'Awards and recognitions', kind: 'textarea' },
  { key: 'publications', label: 'Publications and research', kind: 'textarea' },
];

const bedFields = [
  { key: 'beds_available', label: 'Inpatient beds available', kind: 'bool' },
  { key: 'beds', label: 'Number of beds', kind: 'number' },
  { key: 'icu_beds', label: 'ICU beds', kind: 'number' },
  { key: 'operating_rooms', label: 'Operating rooms', kind: 'number' },
];

export const DETAIL_FIELDS = {
  doctor: personFields,
  alt_practitioner: personFields,
  facility: [...orgFields, ...bedFields],
  alt_centre: orgFields,
  tourism: [
    { key: 'is_agent', label: 'This is a medical tourism agent (not a hospital)', kind: 'bool' },
    { key: 'primary_services', label: 'Primary services', kind: 'text' },
    { key: 'additional_services', label: 'Additional services', kind: 'list' },
    { key: 'procedures_offered', label: 'Procedures offered', kind: 'list' },
    { key: 'treatments_done', label: 'Treatments done (with counts or outcomes)', kind: 'textarea' },
    { key: 'destination_countries', label: 'Destination countries', kind: 'list' },
    { key: 'languages', label: 'Language capability', kind: 'list' },
    { key: 'facility_type', label: 'Facility type', kind: 'lookup', group: 'facility_type' },
    { key: 'facilities', label: 'Facilities', kind: 'multi', group: 'facilities' },
    { key: 'has_hospital', label: 'Has own hospital', kind: 'bool' },
    ...bedFields.slice(1),
    { key: 'payment_modes', label: 'Payment modes', kind: 'multi', group: 'payment_modes' },
    { key: 'avg_international_patients', label: 'Average international patients per year', kind: 'number' },
    { key: 'international_cuisine', label: 'International cuisine available', kind: 'bool' },
    { key: 'hotel_food', label: 'Hotel / food arranged with hospital', kind: 'bool' },
    { key: 'telemedicine', label: 'Telemedicine for overseas patients', kind: 'bool' },
    { key: 'video_consult', label: 'Video consultation before travel', kind: 'bool' },
    { key: 'international_desk', label: 'Dedicated international patient desk', kind: 'bool' },
    { key: 'travel_desk', label: 'Travel desk in hospital', kind: 'bool' },
    { key: 'visa_assistance', label: 'Visa assistance', kind: 'bool' },
    { key: 'appointment_booking', label: 'Appointment booking before arrival', kind: 'bool' },
    { key: 'accreditation', label: 'International accreditation / collaboration', kind: 'bool' },
    { key: 'accreditation_details', label: 'Accreditation details (JCI, ACHS...)', kind: 'textarea' },
    { key: 'services_international', label: 'Services for international patients', kind: 'textarea' },
    { key: 'accommodation', label: 'Accommodation choices for patients', kind: 'textarea' },
    { key: 'connectivity', label: 'Connectivity (airport, rail, transport)', kind: 'table',
      columns: [['mode', 'Mode'], ['name', 'Name'], ['distance', 'Distance from hospital']] },
    { key: 'hotels_nearby', label: 'Hotels nearby', kind: 'table',
      columns: [['name', 'Name'], ['class', 'Class'], ['rooms', 'Rooms'], ['price', 'Price per night'], ['distance', 'Distance'], ['url', 'Website']] },
    { key: 'sightseeing', label: 'Nearest sightseeing', kind: 'table',
      columns: [['place', 'Place'], ['distance', 'Distance'], ['address', 'Address'], ['transport', 'Local transport']] },
    { key: 'finance_tieups', label: 'Finance tie-ups', kind: 'table',
      columns: [['name', 'Name'], ['area', 'Area'], ['contact', 'Contact name'], ['phone', 'Contact number']] },
    { key: 'insurance_tieups', label: 'Insurance tie-ups', kind: 'table',
      columns: [['name', 'Name'], ['area', 'Area'], ['contact', 'Contact name'], ['phone', 'Contact number']] },
    { key: 'media_links', label: 'Photo / video links', kind: 'list' },
    { key: 'contact_name', label: 'Contact person', kind: 'text', private: true },
    { key: 'contact_phone', label: 'Contact phone', kind: 'text', private: true },
    { key: 'contact_email', label: 'Contact email', kind: 'text', private: true },
  ],
};

// Columns of the profiles table that admins/owners may edit, and that CSV import maps.
export const CORE_FIELDS = [
  'name', 'first_name', 'middle_name', 'last_name', 'gender', 'trading_name', 'abn', 'primary_practice',
  'summary', 'biography', 'email', 'email2', 'phone', 'phone2', 'website', 'twitter', 'facebook',
  'building', 'level_number', 'unit_number', 'street_number', 'street', 'suburb', 'state', 'postcode', 'country',
  'lat', 'lng', 'photo_url', 'accepting_new_patients', 'telehealth', 'call_for_action_title', 'call_for_action_url',
];
export const ADMIN_ONLY_FIELDS = ['is_verified', 'priority', 'is_pub', 'is_hld', 'plan', 'claim_expires_at'];

export const PLANS = {
  basic:    { label: 'Basic',    defaultPrice: 0,   months: 12, priority: 0,  features: ['Claim and verify your listing', 'Edit contact details and hours', 'Reply to reviews'] },
  standard: { label: 'Standard', defaultPrice: 150, months: 12, priority: 10, features: ['Everything in Basic', 'Photo gallery', 'Call-to-action button (book now, website)', 'Higher placement in search', 'Profile visit reports'] },
  premium:  { label: 'Premium',  defaultPrice: 250, months: 12, priority: 20, features: ['Everything in Standard', 'Top placement in search and map', 'Featured on the home page', 'AI review summary on your profile', 'Priority support'] },
};

export const DEFAULT_LOOKUPS = {
  facility_type: ['Public hospital', 'Private hospital', 'Medical centre', 'Specialist clinic', 'Day surgery', 'Diagnostic / imaging', 'Pathology', 'Allied health clinic', 'Wellness centre', 'Rehabilitation'],
  facilities: ['Parking', 'Wheelchair access', 'Pharmacy on site', 'Pathology on site', 'Imaging on site', 'Emergency department', 'Interpreter services', 'Cafe', 'Wi-Fi', 'Public transport nearby'],
  billing_options: ['Bulk billing', 'Mixed billing', 'Private billing', 'Health fund gap cover', 'DVA', 'WorkCover', 'NDIS'],
  appointments: ['Walk-ins welcome', 'Appointments required', 'Online booking', 'Same-day appointments', 'Home visits'],
  contact_method: ['Phone', 'Email', 'Online form', 'In person'],
  payment_modes: ['Cash', 'Credit card', 'Bank transfer', 'Insurance', 'Finance plan'],
  gender: ['Female', 'Male', 'Non-binary', 'Prefer not to say'],
};

export function ratingCategories(type) {
  return PROFILE_TYPES[type]?.ratings || [];
}

export function publicMeta() {
  return {
    types: Object.fromEntries(Object.entries(PROFILE_TYPES).map(([k, v]) => [k, { ...v, fields: DETAIL_FIELDS[k] }])),
    coreFields: CORE_FIELDS,
  };
}
