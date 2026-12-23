// Suggested positions for the volunteer form, by occupation. Any other position can be typed.
const IT = ['Software Developer', 'Software Engineer', 'Senior Software Engineer', 'Web Developer', 'Mobile App Developer', 'Test Engineer / QA', 'Data Analyst', 'UI / UX Designer', 'System / Network Administrator', 'IT Support Executive', 'Business Analyst', 'Team Lead', 'Project Manager'];
const GENERAL = ['Trainee / Intern', 'Assistant', 'Executive', 'Senior Executive', 'Supervisor', 'Team Lead', 'Assistant Manager', 'Manager', 'HR Executive', 'Sales / Marketing Executive', 'Customer Support Executive', 'Technician', 'Director'];

const BY_OCCUPATION = {
  'software / it professional': IT,
  'engineer / it professional': [...IT, 'Civil Engineer', 'Mechanical Engineer', 'Electrical Engineer', 'Site Engineer', 'Design Engineer', 'Production Engineer'],
  'government employee': ['Office Assistant', 'Junior Assistant', 'Assistant', 'Superintendent', 'Village Administrative Officer (VAO)', 'Revenue Inspector', 'Tahsildar', 'Clerk', 'Section Officer', 'Engineer', 'Department Officer'],
  'doctor / healthcare worker': ['Doctor', 'Surgeon', 'Dentist', 'Nurse', 'Pharmacist', 'Lab Technician', 'Physiotherapist', 'Health Inspector', 'ASHA / Community Health Worker', 'Hospital Administrator'],
  'teacher / professor': ['School Teacher', 'Headmaster / Headmistress', 'Physical Education Teacher', 'Lecturer', 'Assistant Professor', 'Associate Professor', 'Professor', 'Head of Department', 'Principal', 'Tutor / Trainer'],
  'business owner / entrepreneur': ['Owner', 'Founder', 'Co-Founder', 'Partner', 'Managing Director', 'CEO'],
  'self-employed': ['Freelancer', 'Consultant', 'Shop Owner', 'Contractor', 'Agent'],
  'farmer / agriculturist': ['Farmer', 'Organic Farmer', 'Dairy Farmer', 'Agricultural Worker', 'Agriculture Officer'],
  'lawyer / legal professional': ['Advocate', 'Junior Advocate', 'Legal Advisor', 'Public Prosecutor', 'Notary'],
  'accountant / finance professional': ['Accountant', 'Junior Accountant', 'Auditor', 'Chartered Accountant', 'Tax Consultant', 'Bank Officer', 'Bank Manager', 'Finance Manager'],
  'social worker / ngo worker': ['Field Worker', 'Social Worker', 'Community Organiser', 'Project Coordinator', 'Programme Manager', 'Trustee / Director'],
  'police / armed forces': ['Constable', 'Head Constable', 'Sub-Inspector', 'Inspector', 'Home Guard', 'Soldier', 'Officer', 'Ex-Serviceman'],
  'artist / creative professional': ['Artist', 'Graphic Designer', 'Photographer', 'Video Editor', 'Musician', 'Dancer', 'Writer', 'Content Creator'],
  'driver / transport worker': ['Auto / Cab Driver', 'Bus Driver', 'Lorry Driver', 'Conductor', 'Delivery Executive'],
  'daily wage worker': ['Construction Worker', 'Mason', 'Painter', 'Electrician', 'Plumber', 'Carpenter', 'Helper'],
  labourer: ['Construction Worker', 'Factory Worker', 'Loader', 'Helper']
};

const NOT_WORKING = ['homemaker', 'retired', 'unemployed'];

const key = occupation => String(occupation || '').trim().toLowerCase();
export const hasJobPosition = occupation => Boolean(key(occupation)) && !NOT_WORKING.includes(key(occupation));
export const jobPositionsFor = occupation => BY_OCCUPATION[key(occupation)] || GENERAL;
