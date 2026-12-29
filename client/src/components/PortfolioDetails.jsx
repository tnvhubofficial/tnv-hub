import { isChennai, CHENNAI_ZONES } from '../data/chennaiZones.js';
import { profileDistrict } from '../data/districts.js';
import { hasJobPosition } from '../data/jobPositions.js';
import { membershipSummary, displayDate } from '../lib/membershipSummary.mjs';
import FieldWorkList, { fieldWorkItems } from './FieldWorkList.jsx';
import ReceiptButton from './ReceiptButton.jsx';

function Fields({title, rows, children}) {
  return <section className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-3">
    <h3 className="font-display text-sm font-bold text-brand-green-dark">{title}</h3>
    <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
      {rows.filter(Boolean).map(([label,value,wide])=>{
        const text=Array.isArray(value)?value.join(', '):value;
        return <div key={label} className={'p-3 bg-neutral-50 rounded-xl border border-neutral-200 min-w-0 '+(wide?'col-span-full':'')}>
          <dt className="text-neutral-600 text-[0.6875rem] uppercase font-bold tracking-wide">{label}</dt>
          <dd className="mt-1 break-words whitespace-pre-line text-sm font-semibold text-neutral-900">{text || <span className="italic font-medium text-neutral-500">Not filled</span>}</dd>
        </div>;
      })}
    </dl>
    {children}
  </section>;
}

export function MembershipDetails({member:p}) {
  const m=membershipSummary(p);
  return <Fields title="Membership & Payment Details" rows={[
    ['Registration source',p.registered_on_previous_site?'Previous website':'TNV Hub'],
    ['Membership type',m.paid || p.participation_type==='membership'?'TNV 365':'Volunteer'],
    ['Current status',m.status],
    m.previous && ['Previous website payment',m.oldPayment?'Paid on '+displayDate(m.oldPayment):'Paid'],
    m.oldEnd && ['Previous website validity',displayDate(m.oldEnd)],
    m.hub && ['TNV Hub payment',m.hubDate?'Paid on '+displayDate(m.hubDate):'Paid'],
    m.pending && m.submitted && ['Payment proof submitted',displayDate(m.submitted)],
    m.paid && p.payment_status==='rejected' && ['Latest submission','Rejected']
  ]}>
    {m.hub && p.receipt_no && p.receipt_no!=='Issued' && <ReceiptButton number={p.receipt_no} className="text-sm text-brand-green-dark font-bold underline">Download receipt · {p.receipt_no}</ReceiptButton>}
  </Fields>;
}

export function RenewalNotice({summary:m,onOpen}) {
  if(!m.reminder)return null;
  const colour=m.pending?'bg-sky-50 border-sky-200 text-sky-900':m.expired?'bg-rose-50 border-rose-200 text-rose-900':'bg-amber-50 border-amber-200 text-amber-950';
  return <section className={'flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5 '+colour} role="status">
    <div><h3 className="font-bold">{m.reminder}</h3>
      <p className="text-sm mt-1">{m.pending?'Your payment proof is being reviewed. No further payment is needed now.':
        (m.expired?'Your membership expired on ':'Your membership expires on ')+displayDate(m.end)+'.'}</p></div>
    <button type="button" className="px-4 py-2 rounded-xl bg-brand-green-dark text-white font-semibold text-sm" onClick={onOpen}>
      {m.pending?'View payment status':'Membership & Renewal'}
    </button>
  </section>;
}

// Shared by the owner and authorized admin detail pages only.
export function PortfolioDetails({member:p,registeredAs}) {
  const district=profileDistrict(p);
  const abroad=p.residency==='abroad' || (!!p.country && p.country!=='India');
  const tn=!abroad && (p.residency?p.residency==='tamil_nadu':!p.state || p.state==='Tamil Nadu');
  const chennai=tn && isChennai(p.district_id || p.volunteering_district || p.district_name);
  const zone=CHENNAI_ZONES.find(z=>z.no===Number(p.zone))?.name || p.zone_name;
  const job=p.occupation?.trim().toLowerCase();
  const school=job==='school student', college=job==='college student';
  const working=job && !school && !college;
  const affiliation=p.affiliation || p.category;
  const leader=p.willing_to_lead===true;
  const skills=Array.isArray(p.skills)?p.skills.map(s=>p.skill_levels?.[s]?s+' ('+p.skill_levels[s]+')':s):p.skills;
  return <>
    <Fields title="Location & Jurisdiction" rows={[
      ['Country',p.country || (abroad?null:'India')],
      abroad && ['Nationality',p.nationality],
      ['State / Region',p.state || (p.residency==='tamil_nadu'?'Tamil Nadu':null)],
      !tn && ['Home District / County',p.home_district],
      ['Volunteering District',district?.name || p.volunteering_district || p.district_name],
      district?.zone && ['TNV Region',district.zone],
      p.native_same_as_volunteering===false && ['Native District',[p.native_district,p.native_state].filter(Boolean)],
      chennai && ['Chennai Corporation Zone',p.zone?[zone,'Zone '+p.zone].filter(Boolean).join(' · '):zone],
      chennai && ['Chennai Ward',p.ward?'Ward '+p.ward:null],
      tn && ['Assembly Constituency',p.assembly_constituency],
      tn && ['Area / Village / Locality',p.panchayat],
      ['Town / City',p.city], [abroad?'Postal Code':'PIN Code',p.pincode], ['Street Address',p.address,true]
    ]}/>
    <Fields title="Affiliation & Occupation" rows={[
      ['Affiliation / Category',affiliation],
      affiliation && affiliation!=='Individual' && ['Organization / College Name',p.organization_name || p.ngo_name],
      ['Occupation / Field',p.occupation],
      p.work_study_status && ['Work / Study Status',p.work_study_status],
      school && ['Standard Studying',p.study_standard],
      college && ['Degree',p.degree], college && ['Year of Study',p.year_of_study], college && ['Department / Class',p.subject],
      working && ['Company / Workplace',p.employer_name],
      working && hasJobPosition(p.occupation) && ['Position / Job Role',p.job_position],
      working && ['Qualification',p.qualification],
      ['Work / College / Locality Area',p.company_area]
    ]}/>
    <Fields title="Volunteering Preferences & Wings" rows={[
      registeredAs && ['Registered as',registeredAs],
      p.participation_type && ['Join Type',p.participation_type==='membership'?'Membership (₹365 / year)':'Volunteer (Free)'],
      ['Wing to Join',p.wing_to_join || p.wing_name || p.wing], ['Department',p.department],
      ['Preferred Mode of Work',p.mode_of_work || p.mode_of_work_list],
      ['When Available',p.availability_days],['Hours per Week',p.availability_hours],
      ['Skills',skills,true],
      ['Field Work & Previous Experience',fieldWorkItems(p).length || p.previous_experience || p.previous_works
        ? <FieldWorkList record={p}/> : null,true],
      ['Why Volunteer (Motivation)',p.motivation,true],
      ['Willing to Lead',leader?'Yes':p.willing_to_lead===false?'No':null],
      leader && ['Leadership Experience',p.leadership_experience],leader && ['Team Size',p.leadership_team_size],
      leader && ['Leadership Areas',p.leadership_areas],leader && ['Initiative Example',p.leadership_initiative,true]
    ]}/>
    <MembershipDetails member={p}/>
  </>;
}
