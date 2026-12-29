// Generated from client/src/lib/registerSchema.js by scripts/sync-portfolio-schema.cjs
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/data/chennaiZones.js
var CHENNAI_DISTRICT_ID;
var init_chennaiZones = __esm({
  "src/data/chennaiZones.js"() {
    CHENNAI_DISTRICT_ID = 3;
  }
});

// src/lib/volunteeringHelpers.js
function tokenizeWords(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/).filter((token) => WORD_TOKEN_HAS_ALNUM.test(token));
}
function countWords(text) {
  return tokenizeWords(text).length;
}
function sanitizeSkillTag(raw) {
  return String(raw || "").replace(/[\u0000-\u001F\u007F]/g, "").replace(/<[^>]*>/g, "").replace(/[<>]/g, "").replace(/,+/g, " ").trim().replace(/\s+/g, " ");
}
var REQUIRE_MOTIVATION_FOR_FRESHER, MAX_EXPERIENCE_WORDS, MAX_MOTIVATION_WORDS, MAX_INITIATIVE_WORDS, MAX_SKILLS, SKILL_MIN_LEN, SKILL_MAX_LEN, LEADERSHIP_EXPERIENCE_OPTIONS, LEADERSHIP_AREAS_OPTIONS, LEADERSHIP_TEAM_SIZE_OPTIONS, SKILL_GROUPS, SKILL_SUGGESTIONS, WORD_TOKEN_HAS_ALNUM;
var init_volunteeringHelpers = __esm({
  "src/lib/volunteeringHelpers.js"() {
    REQUIRE_MOTIVATION_FOR_FRESHER = true;
    MAX_EXPERIENCE_WORDS = 150;
    MAX_MOTIVATION_WORDS = 150;
    MAX_INITIATIVE_WORDS = 100;
    MAX_SKILLS = 20;
    SKILL_MIN_LEN = 2;
    SKILL_MAX_LEN = 40;
    LEADERSHIP_EXPERIENCE_OPTIONS = [
      "Led formal team/club/event",
      "Coordinated informal groups",
      "First time \u2014 eager to learn"
    ];
    LEADERSHIP_AREAS_OPTIONS = [
      "Event Coordination",
      "District / Community Outreach",
      "Youth & Student Teams",
      "Disaster Relief / Field Ops",
      "Media & Documentation",
      "Partnerships / Mobilization"
    ];
    LEADERSHIP_TEAM_SIZE_OPTIONS = [
      "2\u20135 members",
      "6\u201315 members",
      "15+ members"
    ];
    SKILL_GROUPS = [
      {
        category: "Community & Service",
        items: [
          "Community Outreach",
          "Tree Plantation & Ecology",
          "Waste Management",
          "Blood Camp Coordination",
          "Animal Welfare",
          "Fundraising"
        ]
      },
      {
        category: "Leadership & Operations",
        items: [
          "Event Management",
          "Project Management",
          "Crowd & Logistics Management",
          "Public Speaking",
          "Accounting & Finance",
          "Legal Aid & Compliance"
        ]
      },
      {
        category: "Education & Mentoring",
        items: [
          "Teaching & Mentoring",
          "Youth Mobilization",
          "Counseling & Mental Health"
        ]
      },
      {
        category: "Health, Relief & Safety",
        items: [
          "First Aid & CPR",
          "Disaster Relief & Rescue",
          "Medical Camp Support"
        ]
      },
      {
        category: "Sports & Youth",
        items: [
          "Sports Coaching & Fitness",
          "NCC / NSS Leadership",
          "Team Building & Games"
        ]
      },
      {
        category: "Creative & Communication",
        items: [
          "Communication & PR",
          "Translation & Tamil Typing",
          "Documentation & Reporting",
          "Content Writing",
          "Photography",
          "Video Editing",
          "Graphic Design",
          "Social Media Management"
        ]
      },
      {
        category: "Technology & Digital",
        items: [
          "Web Development",
          "Mobile App Development",
          "UI/UX Design",
          "Data Analysis",
          "Python / Coding",
          "Database Management",
          "IT & Tech Support",
          "GIS Mapping",
          "Automation & AI Tools",
          "Cybersecurity"
        ]
      }
    ];
    SKILL_SUGGESTIONS = SKILL_GROUPS.flatMap((g) => g.items);
    WORD_TOKEN_HAS_ALNUM = /[a-zA-Z0-9\u0B80-\u0BFF]/;
  }
});

// src/lib/registerSchema.js
var registerSchema_exports = {};
__export(registerSchema_exports, {
  AVAILABILITY_HOURS: () => AVAILABILITY_HOURS,
  EMAIL_RE: () => EMAIL_RE,
  PINCODE_RE: () => PINCODE_RE,
  USERNAME_RE: () => USERNAME_RE,
  VOLUNTEER_AVAILABILITY_DAYS: () => VOLUNTEER_AVAILABILITY_DAYS,
  createRegistrationSchema: () => createRegistrationSchema,
  portfolioSchema: () => portfolioSchema,
  registerSchema: () => registerSchema
});
var import_zod, USERNAME_RE, EMAIL_RE, PINCODE_RE, HAS_ALNUM_OR_TAMIL_RE, VOLUNTEER_AVAILABILITY_DAYS, AVAILABILITY_HOURS, createRegistrationSchema, registerSchema, portfolioSchema;
var init_registerSchema = __esm({
  "src/lib/registerSchema.js"() {
    import_zod = require("zod");
    init_chennaiZones();
    init_volunteeringHelpers();
    USERNAME_RE = /^[A-Za-z0-9_]{4,20}$/;
    EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    PINCODE_RE = /^\d{6}$/;
    HAS_ALNUM_OR_TAMIL_RE = /[A-Za-z0-9\u0B80-\u0BFF]/;
    VOLUNTEER_AVAILABILITY_DAYS = ["Weekdays", "Weekends", "Daily", "Monthly activities only", "Evenings only", "Flexible / when called"];
    AVAILABILITY_HOURS = ["Less than 3 hours", "3 to 6 hours", "6 to 10 hours", "More than 10 hours"];
    createRegistrationSchema = (portfolio = false) => import_zod.z.object({
      full_name: import_zod.z.string().trim().min(2, "Enter your full name (at least 2 characters).").max(80, "Full name can be at most 80 characters."),
      // Tamil Nadu, another state in India, or outside India
      residency: import_zod.z.enum(["tamil_nadu", "india", "abroad"]).default("tamil_nadu"),
      registration_type: import_zod.z.enum(["volunteer", "club"]).default("volunteer"),
      country: import_zod.z.string().min(1, "Select your country."),
      custom_country: import_zod.z.string().optional().nullable(),
      nationality: import_zod.z.string().optional().nullable(),
      state: import_zod.z.string().optional().nullable(),
      home_district: import_zod.z.string().optional().nullable(),
      city: import_zod.z.string().trim().min(2, "Town / City must be 2\u201380 characters.").max(80, "Town / City must be 2\u201380 characters.").refine((v) => HAS_ALNUM_OR_TAMIL_RE.test(v), "Town / City must contain letters or numbers."),
      passport_number: import_zod.z.string().optional().nullable(),
      id_consent: import_zod.z.boolean().optional(),
      willing_to_lead: import_zod.z.string().optional().nullable(),
      // Checked below against where the volunteer lives
      emergency_relationship: import_zod.z.string().trim().default(""),
      emergency_phone: import_zod.z.string().trim().default(""),
      phone: import_zod.z.string().transform((v) => v.replace(/[\s\-()]/g, "")),
      email: import_zod.z.string().trim().toLowerCase().regex(EMAIL_RE, "Enter a valid email address."),
      photo_path: import_zod.z.string().optional().nullable(),
      dob: import_zod.z.string().optional().nullable(),
      gender: import_zod.z.string().optional().nullable(),
      marital_status: import_zod.z.string().optional().nullable(),
      blood_group: import_zod.z.string().min(1, "Please select your blood group."),
      affiliation: import_zod.z.string().min(1, "Select your affiliation / category."),
      organization_name: import_zod.z.string().optional().nullable(),
      work_study_status: import_zod.z.string().optional().nullable(),
      employer_name: import_zod.z.string().optional().nullable(),
      company_area: import_zod.z.string().optional().nullable(),
      occupation: import_zod.z.string().optional().nullable(),
      study_standard: import_zod.z.string().optional().nullable(),
      degree: import_zod.z.string().optional().nullable(),
      year_of_study: import_zod.z.string().optional().nullable(),
      subject: import_zod.z.string().optional().nullable(),
      job_position: import_zod.z.string().trim().max(100, "Position can be at most 100 characters.").optional().nullable(),
      qualification: import_zod.z.string().optional().nullable(),
      address: import_zod.z.string().trim().min(5, "Enter your address.").max(300, "Address can be at most 300 characters."),
      district_id: import_zod.z.string().min(1, "Select your volunteering district."),
      native_same_as_volunteering: import_zod.z.boolean().optional().default(true),
      native_state: import_zod.z.string().optional().nullable(),
      native_district: import_zod.z.string().trim().max(120, "Native district can be at most 120 characters.").refine((v) => !v || HAS_ALNUM_OR_TAMIL_RE.test(v), "Native district must contain letters or numbers.").optional().nullable(),
      assembly_constituency: import_zod.z.string().optional().nullable(),
      panchayat: import_zod.z.string().trim().max(120, "Area / Village / Locality can be at most 120 characters.").refine((v) => !v || HAS_ALNUM_OR_TAMIL_RE.test(v), "Area / Village / Locality must contain letters or numbers.").optional().nullable(),
      pincode: import_zod.z.string().trim(),
      wing_to_join: import_zod.z.string().min(1, "Select the wing you want to join."),
      department: import_zod.z.string().min(1, "Select a department."),
      mode_of_work: import_zod.z.string().min(1, "Select your preferred mode of work."),
      mode_of_work_list: import_zod.z.array(import_zod.z.string()).optional().default([]),
      availability_days: portfolio ? import_zod.z.enum(VOLUNTEER_AVAILABILITY_DAYS, { errorMap: () => ({ message: "Choose an availability option." }) }) : import_zod.z.string().min(1, "Select when you are available."),
      availability_hours: portfolio ? import_zod.z.enum(AVAILABILITY_HOURS, { errorMap: () => ({ message: "Choose an availability option." }) }) : import_zod.z.string().min(1, "Select how many hours a week you can give."),
      preferred_designation: import_zod.z.string().optional().nullable(),
      participation_type: import_zod.z.string().optional().nullable(),
      past_field_work: import_zod.z.array(import_zod.z.string()).min(1, "Select the field work you have done, or choose Fresher.").refine(
        (arr) => !(arr.includes("Fresher") && arr.length > 1),
        { message: "Fresher cannot be combined with other field work experiences." }
      ),
      skills: import_zod.z.array(import_zod.z.string().transform(sanitizeSkillTag)).max(MAX_SKILLS, `You can add up to ${MAX_SKILLS} skills.`).refine(
        (arr) => arr.every((s) => s.length >= SKILL_MIN_LEN && s.length <= SKILL_MAX_LEN),
        { message: `Each skill must be ${SKILL_MIN_LEN}\u2013${SKILL_MAX_LEN} characters.` }
      ).optional().default([]),
      skill_levels: import_zod.z.record(import_zod.z.string(), import_zod.z.enum(["Familiar", "Confident", "Strong"])).optional().default({}),
      previous_works: import_zod.z.string().trim().optional().nullable().refine((v) => {
        if (!v) return true;
        const trimmed = v.trim();
        if (/^(nil|none|na|n\/a|fresher)$/i.test(trimmed)) return true;
        return countWords(trimmed) <= MAX_EXPERIENCE_WORDS;
      }, {
        message: `Previous experience can have at most ${MAX_EXPERIENCE_WORDS} words.`
      }),
      motivation: import_zod.z.string().trim().optional().nullable().refine((v) => !v || countWords(v) <= MAX_MOTIVATION_WORDS, {
        message: `Response can have at most ${MAX_MOTIVATION_WORDS} words.`
      }),
      leadership_experience: import_zod.z.string().optional().nullable(),
      leadership_areas: import_zod.z.array(import_zod.z.string()).optional().default([]),
      leadership_team_size: import_zod.z.string().optional().nullable(),
      leadership_initiative: import_zod.z.string().trim().optional().nullable().refine((v) => !v || countWords(v) <= MAX_INITIATIVE_WORDS, {
        message: `Leadership example can have at most ${MAX_INITIATIVE_WORDS} words.`
      }),
      aadhaarNumber: import_zod.z.string().transform((v) => (v || "").replace(/[\s-]/g, "")),
      aadhaar: import_zod.z.string().transform((v) => (v || "").replace(/[\s-]/g, "")).optional().nullable(),
      // Chennai only: Greater Chennai Corporation zone and ward
      zone: import_zod.z.string().optional().nullable(),
      ward: import_zod.z.string().optional().nullable(),
      // Set when the volunteer picks a registered organisation from the list
      ngo_id: import_zod.z.string().optional().nullable(),
      password: portfolio ? import_zod.z.undefined() : import_zod.z.string().min(6, "Password must be at least 6 characters."),
      confirm_password: portfolio ? import_zod.z.undefined() : import_zod.z.string().min(1, "Type your password again to confirm.")
    }).superRefine((d, ctx) => {
      const abroad = d.residency === "abroad";
      const add = (path, message) => ctx.addIssue({ code: "custom", path: [path], message });
      if (d.registration_type !== "club") {
        if (!/^[\p{L}\p{M} .’'()-]{1,60}$/u.test(d.emergency_relationship) || !/\p{L}/u.test(d.emergency_relationship)) {
          add("emergency_relationship", "Enter your relationship to the emergency contact.");
        }
        if (!/^[6-9]\d{9}$/.test(d.emergency_phone)) {
          add("emergency_phone", "Enter a 10-digit mobile number starting with 6, 7, 8 or 9.");
        } else if (d.emergency_phone === d.phone.replace(/^\+91/, "")) {
          add("emergency_phone", "Enter a number different from your own mobile number.");
        }
      }
      if (abroad) {
        if (!/^\+[1-9]\d{6,14}$/.test(d.phone)) add("phone", "Enter your number with the country code, for example +971501234567.");
        if (!portfolio && !/^[A-Za-z0-9]{6,12}$/.test((d.passport_number || "").replace(/\s/g, ""))) add("passport_number", "Enter your passport number (6 to 12 letters and numbers).");
        if (!d.country) add("country", "Choose the country you live in.");
        if (d.country === "Other" && !(d.custom_country || "").trim()) add("custom_country", "Enter the country you live in.");
        if (!d.nationality) add("nationality", "Choose your nationality.");
        if (!/^[A-Za-z0-9 -]{3,10}$/.test(d.pincode || "")) add("pincode", "Enter your postal code.");
      } else {
        if (!/^[6-9]\d{9}$/.test(d.phone)) add("phone", "Enter a 10-digit mobile number starting with 6, 7, 8 or 9.");
        if (!portfolio && !/^\d{12}$/.test(d.aadhaarNumber || "")) add("aadhaarNumber", "Aadhaar card number must be exactly 12 digits (numbers only).");
        if (!PINCODE_RE.test(d.pincode || "")) add("pincode", "PIN code must contain exactly 6 digits (numbers only).");
      }
      if (d.country === "India" && !d.state) add("state", "Choose the state you live in.");
      if (d.residency === "india" && !(d.home_district || "").trim()) add("home_district", "Enter your district.");
      if (!d.willing_to_lead) add("willing_to_lead", "Choose Yes or No.");
      if (d.willing_to_lead === "yes") {
        if (!LEADERSHIP_EXPERIENCE_OPTIONS.includes(d.leadership_experience || "")) {
          add("leadership_experience", "Select your prior leadership experience.");
        }
        const areas = Array.isArray(d.leadership_areas) ? d.leadership_areas : [];
        if (areas.length === 0 || !areas.every((a) => LEADERSHIP_AREAS_OPTIONS.includes(a))) {
          add("leadership_areas", "Select at least one area you are comfortable leading.");
        }
        if (!LEADERSHIP_TEAM_SIZE_OPTIONS.includes(d.leadership_team_size || "")) {
          add("leadership_team_size", "Select a comfortable team size.");
        }
      }
      const isFresherSelected = Array.isArray(d.past_field_work) && d.past_field_work.includes("Fresher");
      if (isFresherSelected && REQUIRE_MOTIVATION_FOR_FRESHER && countWords(d.motivation || "") < 1) {
        add("motivation", "Tell us why you want to volunteer.");
      }
      if (!portfolio && d.id_consent !== true) add("id_consent", "Tick the box to agree to how we use your ID number.");
      const occ = (d.occupation || "").trim();
      if (!occ) {
        add("occupation", "Select or type your occupation / field.");
      } else {
        const occLow = occ.toLowerCase();
        if (occLow === "school student") {
          if (!(d.study_standard || "").trim()) add("study_standard", "Enter or select your standard studying.");
        } else if (occLow === "college student") {
          if (!(d.degree || "").trim()) add("degree", "Select or type your degree.");
          if (!(d.year_of_study || "").trim()) add("year_of_study", "Select your year of study.");
          if (!(d.subject || "").trim()) add("subject", "Enter your department or class.");
        } else {
          if (!(d.qualification || "").trim()) add("qualification", "Enter your qualification.");
        }
      }
      if (!(d.company_area || "").trim()) {
        add("company_area", "Enter the area of your workplace, college or home.");
      }
      if (!portfolio && !["volunteer", "membership"].includes(d.participation_type || "")) {
        add("participation_type", "Choose Volunteer or Membership.");
      }
    }).refine((d) => d.password === d.confirm_password, {
      path: ["confirm_password"],
      message: "Passwords do not match. Please verify both passwords."
    }).refine((d) => !d.affiliation || d.affiliation === "Individual" || (d.organization_name || "").trim(), {
      path: ["organization_name"],
      message: "Enter the name of your organization, trust or college."
    }).refine((d) => d.residency !== "tamil_nadu" || String(d.district_id) !== String(CHENNAI_DISTRICT_ID) || Boolean(d.zone), {
      path: ["zone"],
      message: "Choose your Chennai Corporation zone."
    }).refine((d) => d.residency !== "tamil_nadu" || String(d.district_id) !== String(CHENNAI_DISTRICT_ID) || Boolean(d.ward), {
      path: ["ward"],
      message: "Choose your ward."
    });
    registerSchema = createRegistrationSchema();
    portfolioSchema = createRegistrationSchema(true);
  }
});

// <stdin>
module.exports = (init_registerSchema(), __toCommonJS(registerSchema_exports)).portfolioSchema;
