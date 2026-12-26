"use strict";

/* =========================================================
   CLEO 2.0 — PERSONAL INTELLIGENCE
   Career Linkage & Engagement Organizer
   Preserves existing workspace records.
========================================================= */

const THEME_KEY = "cleo.theme";
const R = JuniperRules;

/* Some browsers refuse storage. Juniper then says so instead of losing records quietly. */
let storageMissing = false;
const browserStorage = (() => {
  try {
    localStorage.setItem("juniper.check", "1");
    localStorage.removeItem("juniper.check");
    return localStorage;
  } catch (e) {
    storageMissing = true;
    const kept = {};
    return {
      getItem: k => (k in kept ? kept[k] : null),
      setItem: (k, v) => { kept[k] = String(v); },
      removeItem: k => { delete kept[k]; }
    };
  }
})();

/* Made-up people live under their own keys, never in the real workspace. */
const sampleUser = (() => {
  const asked = window.JUNIPER_SAMPLE ? (browserStorage.getItem("juniper.sample.user") || window.JUNIPER_SAMPLE)
    : new URLSearchParams(location.search).get("sample");
  return Object.prototype.hasOwnProperty.call(JuniperSamples.USERS, asked || "") ? asked : "";
})();
const store = sampleUser
  ? JuniperStore.open(browserStorage, "juniper.sample." + sampleUser)
  : JuniperStore.open(browserStorage, JuniperStore.MAIN_KEY, { legacyKey: JuniperStore.LEGACY_KEY });
let storageProblem = null;
let storageFull = false;

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

let data = loadData();
let currentPage = "today";
let detailView = null;
let modalKind = null;
let editingId = null;
let selectedPhoto = "";
let selectedProfilePhoto = "";
let photoTouched = false;
let activeRecognition = null;
let pendingQuickEntry = null;
let toastTimer;
let discoveryIndex = 0;

function uid() {
  return JuniperStore.newId();
}

function today() {
  return R.localDate();
}

function loadData() {
  const result = store.load();
  storageProblem = result.problem;
  if (sampleUser && !result.problem && !result.data.contacts.length) {
    const made = store.save(JuniperStore.normalize(JuniperSamples.build(sampleUser, R.localDate(), R)));
    return made.data;
  }
  /* The move is saved straight away, so a browser without enough room says so before anything is typed. */
  if (result.older) {
    const moved = store.save(result.data);
    storageFull = moved.reason === "storage";
    return moved.data;
  }
  return result.data;
}

function saveData() {
  const result = store.save(data);
  data = result.data;
  storageFull = result.reason === "storage";
  showNotice();
  if (result.asked) notify("Saved. Something was also changed in another window, so Juniper has a question for you.");
  if (!result.ok) {
    notify(result.reason === "unreadable"
      ? "Not saved. Your saved data needs attention first."
      : "Not saved. This browser is out of space for Juniper.");
  }
  return result.ok;
}

/* Another tab saved. Show its changes unless something is being typed here. */
window.addEventListener("storage", event => {
  if (event.key === JuniperStore.LEGACY_KEY) { showNotice(); return; }
  if (event.key !== store.key || storageProblem) return;
  const active = document.activeElement;
  const typing = active && /INPUT|TEXTAREA/.test(active.tagName) && active.value;
  if ($("#recordModal")?.open || typing) return;
  data = loadData();
  render();
  showNotice();
});

function normalizeCompanyIds(c) {
  const ids = Array.isArray(c.companyIds) ? [...c.companyIds] : [];
  if (c.companyId && !ids.includes(c.companyId)) ids.push(c.companyId);
  return [...new Set(ids.filter(Boolean))];
}

function esc(v = "") {
  return String(v).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}

/* Photos are only shown when they really are pictures. */
function photoSrc(v) {
  return JuniperStore.isPhoto(v) ? v : "";
}

function notify(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function getContact(id) { return data.contacts.find(x => x.id === id); }
function getCompany(id) { return data.companies.find(x => x.id === id); }
function getApplication(id) { return data.applications.find(x => x.id === id); }
function getOutreach(id) { return data.outreach.find(x => x.id === id); }

function contactCompanies(c) {
  return normalizeCompanyIds(c).map(getCompany).filter(Boolean);
}

function companyContacts(id) {
  return data.contacts.filter(c => normalizeCompanyIds(c).includes(id));
}

function companyName(id) {
  return getCompany(id)?.name || "Company not linked";
}

function contactName(id) {
  return getContact(id)?.name || "Contact not linked";
}

/* Keeps the name on past conversations after a contact is deleted. */
function outreachContactName(o) {
  return getContact(o.contactId)?.name ||
    (o.contactName ? o.contactName + " (removed)" : "Contact not linked");
}

function statusLabel(s = "") {
  const labels = {
    interested: "Interested", applied: "Applied",
    interview: "Interview", offer: "Offer received",
    rejected: "Not selected", withdrawn: "Withdrawn",
    unverified: "Unverified", verified: "Verified",
    "needs-review": "Needs review", sent: "Sent",
    drafted: "Drafted", received: "Received",
    replied: "Replied", completed: "Completed",
    "Follow-up needed": "Follow-up needed"
  };
  return labels[s] || s || "Not recorded";
}

function statusClass(s) {
  if (["rejected", "withdrawn"].includes(s)) return "danger";
  if (["interested", "unverified", "drafted", "needs-review",
       "Follow-up needed"].includes(s)) return "warning";
  return s === "verified" ? "verified" : "";
}

function detail(label, value) {
  return `<div class="detail-box">
    <small>${esc(label)}</small><p>${esc(value || "Not recorded")}</p>
  </div>`;
}

/* =========================================================
   NAVIGATION — ADD PROFILE WITHOUT HTML RESTRUCTURING
========================================================= */

function installProfileNavigation() {
  const sidebar = $(".sidebar");

  if (sidebar && !sidebar.querySelector('[data-page="profile"]')) {
    const button = document.createElement("button");
    button.className = "nav-item";
    button.dataset.page = "profile";
    button.innerHTML = "<span>◎</span> My Profile";
    const bottom = $(".sidebar-bottom", sidebar);
    sidebar.insertBefore(button, bottom || null);
  }
}

function navigate(page) {
  currentPage = page;
  detailView = null;
  lastChange = null;
  closeModal();
  markNav();
  render();
  focusHeading();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", event => {
  const nav = event.target.closest("[data-page]");
  if (nav) {
    event.preventDefault();
    navigate(nav.dataset.page);
    return;
  }

  const button = event.target.closest("[data-action]");
  if (!button) return;

  const action = button.dataset.action;
  const id = button.dataset.id || "";

  const actions = {
    ...rolodexActions(id, button),
    "add-contact": () => openContactForm(),
    "edit-contact": () => openContactForm(id),
    "view-contact": () => viewContact(id),
    "add-company": () => openCompanyForm(),
    "edit-company": () => openCompanyForm(id),
    "view-company": () => viewCompany(id),
    "link-existing-contact": () => openLinkContacts(id),
    "add-application": () => openApplicationForm(),
    "edit-application": () => openApplicationForm(id),
    "view-application": () => viewApplication(id),
    "add-outreach": () => openOutreachForm(),
    "edit-outreach": () => openOutreachForm(id),
    "view-outreach": () => viewOutreach(id),
    "back-list": () => { if (detailView) focusNext(`view-${detailView.type}`, detailView.id); detailView = null; lastChange = null; render(); },
    "delete-contact": () => deleteRecord("contacts", id),
    "delete-company": () => deleteRecord("companies", id),
    "delete-application": () => deleteRecord("applications", id),
    "delete-outreach": () => deleteRecord("outreach", id),
    "unlink-contact": () => unlinkContact(id, button.dataset.company),
    "quick-entry": () => processQuickEntry(),
    "edit-profile": () => openProfileForm(),
    "start-discovery": () => startDiscovery(),
    "continue-discovery": () => continueDiscovery(),
    "clear-discovery": () => clearDiscovery(),
    "toggle-discovery": () => toggleDiscovery(),
    "show-memory": () => renderMemory(),
    "profile-home": () => renderProfile()
  };

  if (actions[action]) actions[action]();
});

/* =========================================================
   PAGE RENDERING
========================================================= */

function render() {
  if (storageProblem) {
    renderRecovery();
    return;
  }
  $("#app").dataset.view = currentPage;
  const pages = {
    today: renderToday,
    home: renderHome,
    contacts: renderContacts,
    companies: renderCompanies,
    applications: renderApplications,
    outreach: renderOutreach,
    profile: renderProfile
  };
  (pages[currentPage] || renderToday)();
  enhanceVoiceFields($("#mainContent"));
}

function pageHeader(kicker, title, description, buttonText = "", action = "") {
  return `
    <span class="eyebrow">${esc(kicker)}</span>
    <div class="page-heading">
      <div><h1>${esc(title)}</h1><p>${esc(description)}</p></div>
      ${buttonText
        ? `<button class="button button-primary" data-action="${action}">+ ${esc(buttonText)}</button>`
        : ""}
    </div>`;
}

function emptyState(title, description) {
  return `<div class="empty-state"><strong>${esc(title)}</strong><p>${esc(description)}</p></div>`;
}

/* =========================================================
   HOME
========================================================= */

function renderHome() {
  const followups = data.followUps.filter(f =>
    f.status === "Open" && (!f.due || f.due <= today())).length;

  const recent = [...data.applications]

    .sort((a, b) => (b.submitted || "").localeCompare(a.submitted || ""))
    .slice(0, 4);

  const p = data.profile;
  const profileProgress = profileCompletion();

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("YOUR WORKSPACE", "A little progress.",
        "Your career journey, organized at your pace.")}

      <div class="stats">
        <div class="stat"><strong>${data.applications.length}</strong><span>Opportunities</span></div>
        <div class="stat"><strong>${data.contacts.length}</strong><span>Connections</span></div>
        <div class="stat"><strong>${followups}</strong><span>Follow-ups</span></div>
      </div>

      <section class="quick-entry">
        <h3>Just tell Cleo what happened.</h3>
        <p>Talk naturally. Cleo will organize the details for your approval.</p>
        <textarea class="form-control" id="quickEntryText"
          aria-label="Tell Cleo what happened" placeholder="Tell Cleo what happened in your own words..."></textarea>
        <div class="quick-entry-actions">
          <span class="form-help">Nothing saves without your approval.</span>
          <button class="button button-primary" data-action="quick-entry">
            Organize this for me →
          </button>
        </div>
        <div id="quickEntryResult" class="quick-entry-result" aria-live="polite"></div>
      </section>

      <div class="section-heading"><h3>Your profile</h3></div>
      <div class="detail-box">
        <strong>${p.preferredName ? "Hello, " + esc(p.preferredName) : "Let's get to know you."}</strong>
        <p>${profileProgress}% complete. A more complete profile helps Cleo find opportunities that fit your life and goals.</p>
        <button class="button button-secondary" data-page="profile">
          ${profileProgress ? "Continue building your profile" : "Create your profile"} →
        </button>
      </div>

      <div class="section-heading"><h3>Quick access</h3></div>
      <div class="quick-grid">
        <button class="quick-card" data-action="add-application"><strong>＋ Add an opportunity</strong><span>Track a position worth exploring.</span></button>
        <button class="quick-card" data-action="add-contact"><strong>＋ Add a connection</strong><span>Remember the people behind opportunities.</span></button>
        <button class="quick-card" data-page="companies"><strong>▦ Company directory</strong><span>Keep research, contacts and jobs together.</span></button>
        <button class="quick-card" data-action="add-outreach"><strong>✉ Record a conversation</strong><span>Remember who you contacted.</span></button>
      </div>

      <div class="section-heading">
        <h3>Recent opportunities</h3>
        <button class="text-button" data-page="applications">View all →</button>
      </div>
      ${recent.length
        ? `<div class="record-list">${recent.map(applicationCard).join("")}</div>`
        : emptyState("Start wherever you are.", "One meaningful step is enough.")}

      <div class="detail-box"><p>A note from Cleo: You're building relationships, not just submitting applications. ♡</p></div>
    </section>`;
}

/* =========================================================
   PERSONAL PROFILE — COMPLETION
========================================================= */

const PROFILE_FIELDS = [
  "preferredName", "location", "bio", "careerHistory",
  "education", "certifications", "skills", "strengths",
  "interests", "industries", "targetRoles", "careerGoals",
  "salaryMinimum", "salaryTarget", "workArrangement",
  "commute", "schedule", "exclusions", "dealbreakers"
];

function profileCompletion() {
  const p = data.profile;
  const filled = PROFILE_FIELDS.filter(k =>
    String(p[k] || "").trim().length > 0
  ).length;
  return Math.round(filled / PROFILE_FIELDS.length * 100);
}

/* =========================================================
   PROFILE PAGE
========================================================= */

function renderProfile() {
  const p = data.profile;
  const progress = profileCompletion();
  const questionsDone = p.completedQuestions.length;

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("YOUR PERSONAL SPACE", "My profile.",
        "The more Cleo understands you, the more useful she becomes.")}

      <div class="profile-hero">
        <div class="profile-avatar" id="profileAvatarDisplay">
          ${photoSrc(p.photo) ? `<img class="profile-photo-image" src="${photoSrc(p.photo)}" alt="Your profile photo">` : "♡"}
        </div>
        <div>
          <span class="eyebrow">YOUR CAREER COMPANION</span>
          <h2>${esc(p.preferredName || p.name || "Let's get acquainted.")}</h2>
          <p>${esc(p.location || "Your profile is yours to shape.")}</p>
        </div>
      </div>

      <div class="detail-box">
        <div class="section-heading">
          <h3>Profile progress</h3>
          <strong>${progress}%</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${progress}%"></div>
        </div>
        <p>There's no rush. You can build this a little at a time.</p>
      </div>

      <div class="section-heading"><h3>Get to know you</h3></div>
      <div class="profile-feature">
        <div>
          <span class="eyebrow">A CONVERSATION WITH CLEO</span>
          <h3>Let's get to know you.</h3>
          <p>A short discovery experience. Answer when you feel like it, skip anything, and come back later.</p>
          <p><strong>${questionsDone} of ${DISCOVERY_QUESTIONS.length} questions answered</strong></p>
        </div>
        <button class="button button-primary" data-action="start-discovery">
          ${questionsDone ? "Continue discovery" : "Get started"} →
        </button>
      </div>

      <div class="section-heading">
        <h3>Your information</h3>
        <button class="text-button" data-action="edit-profile">Edit profile →</button>
      </div>

      <div class="profile-section-grid">
        ${profileSectionCard("About me", "Name, location and personal background",
          p.preferredName || p.name || "Not started")}
        ${profileSectionCard("My career", "Experience, education and qualifications",
          p.careerHistory ? "Information added" : "Not started")}
        ${profileSectionCard("My strengths", "Skills, interests and what motivates you",
          p.skills ? "Information added" : "Not started")}
        ${profileSectionCard("Career goals", "Roles, industries and ambitions",
          p.targetRoles || "Not started")}
        ${profileSectionCard("My ideal job", "Salary, schedule and work preferences",
          p.workArrangement || "Not started")}
        ${profileSectionCard("My boundaries", "Deal-breakers and excluded employers",
          p.exclusions || "Not started")}
      </div>

      <div class="section-heading"><h3>What CLEO knows</h3></div>
      <div class="detail-box">
        <p>Review and manage information that CLEO can use to personalize your experience.</p>
        <button class="button button-secondary" data-action="show-memory">Review my information →</button>
      </div>

      <div class="section-heading"><h3>Discovery settings</h3></div>
      <div class="detail-box">
        <strong>Career opportunity discovery</strong>
        <p>Allow CLEO to use your profile as the basis for future job and company research.</p>
        <p>${p.discoveryEnabled ? "Discovery enabled" : "Discovery not enabled"}</p>
        <button class="button button-secondary" data-action="toggle-discovery">
          ${p.discoveryEnabled ? "Turn discovery off" : "Enable discovery"}
        </button>
      </div>

      <div class="detail-box">
        <strong>Personal memory</strong>
        <p>CLEO can use information you choose to share to make your experience more personal.</p>
        <p>${p.memoryEnabled ? "Memory enabled" : "Memory paused"}</p>
        <button class="button button-secondary" id="memoryToggle">
          ${p.memoryEnabled ? "Pause memory" : "Enable memory"}
        </button>
      </div>
      ${dataSection()}
    </section>`;

  bindDataSection();
  $("#memoryToggle").onclick = () => {
    p.memoryEnabled = !p.memoryEnabled;
    saveData();
    renderProfile();
    notify(p.memoryEnabled ? "Personal memory enabled." : "Personal memory paused.");
  };
}

function profileSectionCard(title, description, value) {
  return `<div class="detail-box">
    <strong>${esc(title)}</strong>
    <p>${esc(description)}</p>
    <small>${esc(value)}</small>
    <button class="text-button" data-action="edit-profile">Edit →</button>
  </div>`;
}

/* =========================================================
   PROFILE FORM
========================================================= */

function field(label, name, value = "", type = "text", placeholder = "") {
  return `<label class="form-field">
    ${esc(label)}
    <input class="form-control" name="${name}" type="${type}"
      value="${esc(value)}" placeholder="${esc(placeholder)}">
  </label>`;
}

function area(label, name, value = "", placeholder = "") {
  return `<label class="form-field wide">
    ${esc(label)}
    <textarea class="form-control" name="${name}" rows="3"
      placeholder="${esc(placeholder)}">${esc(value)}</textarea>
  </label>`;
}

function choice(label, name, options, selected) {
  return `<label class="form-field">
    ${esc(label)}
    <select class="form-control" name="${name}">
      ${options.map(v => `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(v)}</option>`).join("")}
    </select>
  </label>`;
}

function select(label, name, options, selected = "") {
  return `<label class="form-field">
    ${esc(label)}
    <select class="form-control" name="${name}">
      ${options.map(option => {
        const value = typeof option === "string" ? option : option.value;
        const text = typeof option === "string" ? option : option.label;
        return `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(text)}</option>`;
      }).join("")}
    </select>
  </label>`;
}

function openProfileForm() {
  const p = data.profile;
  selectedProfilePhoto = p.photo || "";
  photoTouched = false;

  openModal("profile", "Your personal profile", `
    <p class="form-help">This is your information. You can change it whenever you want. You don't need to complete every field.</p>

    <div class="profile-photo-control">
      <div class="profile-photo-preview" id="profilePhotoPreview">
        ${photoSrc(p.photo) ? `<img class="profile-photo-image" src="${photoSrc(p.photo)}" alt="Profile photo preview">` : "<span>♡</span>"}
      </div>
      <div class="profile-photo-actions">
        <strong>Profile photograph</strong>
        <p class="form-help">Choose a photo on desktop or take one with your phone.</p>
        <button type="button" class="button button-secondary" id="chooseProfilePhoto">Choose photo</button>
        <button type="button" class="button button-secondary" id="useProfileCamera">Use camera</button>
        <button type="button" class="button button-quiet" id="removeProfilePhoto">Remove photo</button>
        <input type="file" id="profilePhotoInput" accept="image/*" hidden>
        <input type="file" id="profileCameraInput" accept="image/*" capture="user" hidden>
      </div>
    </div>

    <h3 class="form-section-title">About me</h3>
    <div class="form-grid">
      ${field("Full name", "name", p.name)}
      ${field("What should CLEO call you?", "preferredName", p.preferredName)}
      ${field("City or general location", "location", p.location)}
      ${area("A little about me", "bio", p.bio, "Tell us what you would like Cleo to know about you.")}
    </div>

    <h3 class="form-section-title">Professional background</h3>
    <div class="form-grid">
      ${area("Career history", "careerHistory", p.careerHistory, "Experience, previous roles and transferable skills.")}
      ${area("Education", "education", p.education)}
      ${area("Certifications and qualifications", "certifications", p.certifications)}
      ${area("Skills", "skills", p.skills)}
      ${area("Strengths", "strengths", p.strengths)}
    </div>

    <h3 class="form-section-title">Interests and ambitions</h3>
    <div class="form-grid">
      ${area("Professional interests", "interests", p.interests)}
      ${area("Industries of interest", "industries", p.industries)}
      ${area("Roles I'm interested in", "targetRoles", p.targetRoles)}
      ${area("Long-term career goals", "careerGoals", p.careerGoals)}
      ${area("Personal interests", "personalInterests", p.personalInterests)}
    </div>

    <h3 class="form-section-title">My ideal job</h3>
    <div class="form-grid">
      ${field("Minimum acceptable salary", "salaryMinimum", p.salaryMinimum)}
      ${field("Desired salary", "salaryTarget", p.salaryTarget)}
      ${choice("Work arrangement", "workArrangement",
        ["Flexible", "Remote", "Hybrid", "Onsite"], p.workArrangement)}
      ${field("Preferred commute", "commute", p.commute)}
      ${field("Preferred schedule", "schedule", p.schedule)}
    </div>

    <h3 class="form-section-title">My boundaries and preferences</h3>
    <div class="form-grid">
      ${area("Employers, industries or roles to avoid", "exclusions", p.exclusions)}
      ${area("Deal-breakers", "dealbreakers", p.dealbreakers)}
      ${area("Writing style and communication preferences", "writingStyle", p.writingStyle)}
      ${area("Additional notes for CLEO", "additionalNotes", p.additionalNotes)}
    </div>

    <p class="form-help">Resume uploads and automatic resume parsing will be added in a later development stage.</p>
  `);

  $("#chooseProfilePhoto").onclick = () => $("#profilePhotoInput").click();
  $("#useProfileCamera").onclick = () => $("#profileCameraInput").click();
  $("#profilePhotoInput").onchange = e => handleProfilePhoto(e.target.files[0]);
  $("#profileCameraInput").onchange = e => handleProfilePhoto(e.target.files[0]);
  $("#removeProfilePhoto").onclick = () => {
    selectedProfilePhoto = "";
    photoTouched = true;
    updateProfilePhotoPreview("");
  };
}

/* =========================================================
   DISCOVERY QUESTIONNAIRE — 12 QUESTIONS
========================================================= */

const DISCOVERY_QUESTIONS = [
  {
    id: "motivation",
    title: "What makes work feel meaningful?",
    help: "What makes you feel that your time and effort matter?",
    field: "careerGoals",
    placeholder: "I enjoy..."
  },
  {
    id: "strengths",
    title: "What do people come to you for?",
    help: "Think about the things you naturally do well.",
    field: "strengths",
    placeholder: "People often ask me to..."
  },
  {
    id: "communication",
    title: "How do you like to communicate and collaborate?",
    help: "Think about feedback, teamwork, independence and how you prefer to share ideas.",
    field: "communicationStyle",
    placeholder: "I communicate best when..."
  },
  {
    id: "environment",
    title: "What kind of work environment suits you?",
    help: "Think about independence, teamwork, pace and culture.",
    field: "interests",
    placeholder: "I work best when..."
  },
  {
    id: "roles",
    title: "What kinds of roles interest you?",
    help: "Include dream jobs and unexpected possibilities.",
    field: "targetRoles",
    placeholder: "I'm interested in..."
  },
  {
    id: "industries",
    title: "Which industries interest you?",
    help: "What subjects, companies or problems excite you?",
    field: "industries",
    placeholder: "Industries I would explore..."
  },
  {
    id: "schedule",
    title: "What does your ideal workday look like?",
    help: "Consider hours, flexibility and work location.",
    field: "schedule",
    placeholder: "My ideal schedule..."
  },
  {
    id: "salary",
    title: "What are your compensation expectations?",
    help: "Share a range or explain what matters beyond salary.",
    field: "salaryTarget",
    placeholder: "My target compensation..."
  },
  {
    id: "boundaries",
    title: "What would make you turn down a job?",
    help: "Think about commute, employers, hours and responsibilities.",
    field: "dealbreakers",
    placeholder: "I would not accept..."
  },
  {
    id: "writing",
    title: "How should CLEO communicate for you?",
    help: "Describe your preferred writing style and tone.",
    field: "writingStyle",
    placeholder: "I prefer writing that..."
  },
  {
    id: "personal",
    title: "What should CLEO know about you personally?",
    help: "Hobbies, interests, local connections and the little things that make you you.",
    field: "personalInterests",
    placeholder: "Outside of work..."
  },
  {
    id: "story",
    title: "Anything else you want CLEO to understand?",
    help: "Your experience, circumstances, ambitions or anything important.",
    field: "additionalNotes",
    placeholder: "Something else I want CLEO to know..."
  }
];

function startDiscovery() {
  discoveryIndex = findNextDiscoveryQuestion();
  renderDiscovery();
}

function findNextDiscoveryQuestion() {
  const completed = data.profile.completedQuestions || [];
  const index = DISCOVERY_QUESTIONS.findIndex(q => !completed.includes(q.id));
  return index === -1 ? 0 : index;
}

function continueDiscovery() {
  discoveryIndex = findNextDiscoveryQuestion();
  renderDiscovery();
}

function renderDiscovery() {
  const question = DISCOVERY_QUESTIONS[discoveryIndex];
  if (!question) return;

  openModal("discovery", "Getting to know you", `
    <div class="discovery-progress">
      <div class="progress-track">
        <div class="progress-fill" style="width:${(discoveryIndex + 1) / DISCOVERY_QUESTIONS.length * 100}%"></div>
      </div>
      <p>Question ${discoveryIndex + 1} of ${DISCOVERY_QUESTIONS.length}</p>
    </div>
    <h2>${esc(question.title)}</h2>
    <p>${esc(question.help)}</p>
    <textarea class="form-control" id="discoveryAnswer" rows="5"
      placeholder="${esc(question.placeholder)}">${esc(data.profile[question.field] || "")}</textarea>
    <div class="discovery-actions">
      <button type="button" class="button button-quiet" id="discoverySkip">Skip for now</button>
      <button type="button" class="button button-primary" id="discoverySave">
        ${discoveryIndex === DISCOVERY_QUESTIONS.length - 1 ? "Finish" : "Save and continue"} →
      </button>
    </div>
  `);

  $("#discoverySave").onclick = () => saveDiscoveryAnswer(question);
  $("#discoverySkip").onclick = () => {
    discoveryIndex = (discoveryIndex + 1) % DISCOVERY_QUESTIONS.length;
    renderDiscovery();
  };
}

function saveDiscoveryAnswer(question) {
  const answer = $("#discoveryAnswer")?.value.trim() || "";
  if (answer) {
    data.profile[question.field] = answer;
    data.profile.discoveryAnswers[question.id] = answer;
    if (!data.profile.completedQuestions.includes(question.id)) {
      data.profile.completedQuestions.push(question.id);
    }
    saveData();
  }

  if (discoveryIndex < DISCOVERY_QUESTIONS.length - 1) {
    discoveryIndex++;
    renderDiscovery();
  } else {
    closeModal();
    renderProfile();
    notify("Your discovery answers have been saved.");
  }
}

async function clearDiscovery() {
  if (!await askFirst("Clear your discovery answers? Answers you have since edited in your profile stay.", "Clear answers")) return;
  const p = data.profile;
  DISCOVERY_QUESTIONS.filter(q => p.completedQuestions.includes(q.id)).forEach(q => {
    const recorded = p.discoveryAnswers[q.id];
    if (recorded === undefined || p[q.field] === recorded) p[q.field] = "";
  });
  p.completedQuestions = [];
  p.discoveryAnswers = {};
  if (!saveData()) return;
  renderProfile();
  notify("Discovery answers cleared.");
}

function toggleDiscovery() {
  data.profile.discoveryEnabled = !data.profile.discoveryEnabled;
  saveData();
  renderProfile();
  notify(data.profile.discoveryEnabled
    ? "Career discovery enabled."
    : "Career discovery paused.");
}

function renderMemory() {
  const p = data.profile;
  const items = [
    ["Preferred name", p.preferredName],
    ["Location", p.location],
    ["Career background", p.careerHistory],
    ["Education", p.education],
    ["Skills", p.skills],
    ["Strengths", p.strengths],
    ["Interests", p.interests],
    ["Target roles", p.targetRoles],
    ["Career goals", p.careerGoals],
    ["Work preferences", p.workArrangement],
    ["Schedule", p.schedule],
    ["Writing style", p.writingStyle],
    ["Communication preferences", p.communicationStyle],
    ["Personal interests", p.personalInterests],
    ["Additional notes", p.additionalNotes]
  ].filter(([, value]) => String(value || "").trim());

  openModal("memory", "What CLEO knows", `
    <p class="form-help">This is information you've shared with CLEO. You can edit it from your profile.</p>
    ${items.length ? items.map(([label, value]) => `
      <div class="memory-item">
        <strong>${esc(label)}</strong><p>${esc(value)}</p>
      </div>`).join("") : emptyState("Nothing saved yet.", "Your profile information will appear here as you add it.")}
    <button type="button" class="button button-primary" id="memoryEdit">Edit my profile</button>
  `, null, { save: false });

  $("#memoryEdit").onclick = () => openProfileForm();
}

/* =========================================================
   CONTACTS — ROLODEX
========================================================= */

function renderContacts() {
  if (detailView?.type === "contact") {
    viewContact(detailView.id);
    return;
  }

  const contacts = [...data.contacts].sort((a, b) =>
    (a.name || "").localeCompare(b.name || "")
  );

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("YOUR CONNECTIONS", "Your Rolodex.",
        "Remember the people behind the opportunities.",
        "Add contact", "add-contact")}
      <div class="search-row">
        <input type="search" id="contactSearch" aria-label="Find someone" class="form-control"
          placeholder="Find someone by name, company or role...">
        <span>${contacts.length} contacts</span>
      </div>
      <div class="record-list" id="contactList">
        ${contacts.length ? contacts.map(contactCard).join("")
          : emptyState("Your Rolodex is ready.", "Add someone you want to remember.")}
      </div>
    </section>`;

  $("#contactSearch").oninput = e => {
    const q = e.target.value.toLowerCase();
    $$("#contactList .record-card").forEach(card => {
      card.hidden = !card.textContent.toLowerCase().includes(q);
    });
  };
}

/* The name is the real button. It covers the whole card, for a finger, a mouse, a keyboard or a screen reader. */
function cardButton(label, action, id) {
  return `<strong><button type="button" class="card-open" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button></strong>`;
}

function contactCard(c) {
  const companies = contactCompanies(c);
  return `
    <article class="record-card" data-action="view-contact" data-id="${esc(c.id)}">
      <div class="record-avatar">
        ${photoSrc(c.photo) ? `<img src="${photoSrc(c.photo)}" alt="">` : "♙"}
      </div>
      <div class="record-info">
        ${cardButton(c.name || "Unnamed contact", "view-contact", c.id)}
        <p>${esc(c.title || "Role not recorded")}</p>
        <small>${companies.map(company => esc(company.name)).join(" · ") || "No company linked"}</small>
      </div>
      <span class="record-arrow" aria-hidden="true">→</span>
    </article>`;
}

/* A phone photo can be several megabytes. A small copy keeps storage from filling up. */
async function shrinkPhoto(file) {
  if (!file) return "";
  if (!file.type.startsWith("image/")) {
    notify("Please choose an image.");
    return "";
  }
  const url = URL.createObjectURL(file);
  try {
    return await smallCopy(url);
  } catch (e) {
    notify("That photo could not be read. Try a JPEG or PNG.");
    return "";
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function smallCopy(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .82);
}

async function handleContactPhoto(file) {
  const photo = await shrinkPhoto(file);
  if (!photo) return;
  selectedPhoto = photo;
  photoTouched = true;
  updateContactPhotoPreview(selectedPhoto);
}

function updateContactPhotoPreview(src) {
  const preview = $("#contactPhotoPreview");
  if (!preview) return;
  preview.innerHTML = src
    ? `<img src="${esc(photoSrc(src))}" alt="Contact photo preview">`
    : "<span>♙</span>";
}

async function handleProfilePhoto(file) {
  const photo = await shrinkPhoto(file);
  if (!photo) return;
  selectedProfilePhoto = photo;
  photoTouched = true;
  updateProfilePhotoPreview(selectedProfilePhoto);
}

function updateProfilePhotoPreview(src) {
  const preview = $("#profilePhotoPreview");
  if (!preview) return;
  preview.innerHTML = src
    ? `<img class="profile-photo-image" src="${esc(photoSrc(src))}" alt="Profile photo preview">`
    : "<span>♡</span>";
}

/* =========================================================
   COMPANIES — DIRECTORY
========================================================= */

function renderCompanies() {
  if (detailView?.type === "company") {
    viewCompany(detailView.id);
    return;
  }

  const companies = [...data.companies].sort((a, b) =>
    (a.name || "").localeCompare(b.name || "")
  );

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("YOUR NETWORK", "Companies.",
        "Keep people, opportunities and research connected.",
        "Add company", "add-company")}
      <input class="form-control" id="companySearch" aria-label="Find a company"
        placeholder="Search companies..." type="search">
      <div class="record-list" id="companyList">
        ${companies.length ? companies.map(companyCard).join("")
          : emptyState("No companies yet.",
            "Add one here or let CLEO create it from Quick Entry.")}
      </div>
    </section>`;

  $("#companySearch").oninput = e => {
    const q = e.target.value.toLowerCase();
    $$("#companyList .record-card").forEach(card => {
      card.hidden = !card.textContent.toLowerCase().includes(q);
    });
  };
}

function companyCard(c) {
  return `
    <article class="record-card" data-action="view-company" data-id="${esc(c.id)}">
      <div class="record-avatar">▦</div>
      <div class="record-info">
        ${cardButton(c.name, "view-company", c.id)}
        <p>${esc(c.industry || "Industry not recorded")}</p>
        <small>${companyContacts(c.id).length} contacts ·
          ${data.applications.filter(a => a.companyId === c.id).length} applications</small>
      </div>
      <span class="status-pill">${esc(statusLabel(c.verification))}</span>
    </article>`;
}

function viewCompany(id) {
  const c = getCompany(id);
  if (!c) return;

  detailView = { type: "company", id };
  const contacts = companyContacts(id);
  const applications = data.applications.filter(a => a.companyId === id);

  $("#mainContent").innerHTML = `
    <section class="page">
      <button class="text-button" data-action="back-list">← Back to companies</button>
      <span class="eyebrow">COMPANY PROFILE</span>
      <h1>${esc(c.name)}</h1>
      <p>${esc(c.industry || "")}</p>
      <div class="detail-grid">
        ${detail("Location", c.location)}
        ${detail("Website", c.website)}
        ${detail("Industry", c.industry)}
        ${detail("Verification", statusLabel(c.verification))}
      </div>
      ${detail("Company notes", c.notes)}

      <div class="section-heading">
        <h3>People in your Rolodex</h3>
        <button class="button button-secondary"
          data-action="link-existing-contact" data-id="${esc(id)}">
          + Link existing contact
        </button>
      </div>
      <div class="record-list">
        ${contacts.length ? contacts.map(contactCard).join("")
          : emptyState("No contacts linked.", "Add people from your Rolodex.")}
      </div>

      <div class="section-heading"><h3>Applications</h3></div>
      <div class="record-list">
        ${applications.length ? applications.map(applicationCard).join("")
          : emptyState("No applications yet.", "Applications will appear here.")}
      </div>

      <div class="detail-actions">
        <button class="button button-primary"
          data-action="edit-company" data-id="${esc(id)}">Edit company</button>
        <button class="button button-quiet"
          data-action="delete-company" data-id="${esc(id)}">Delete company</button>
      </div>
    </section>`;
}

function openCompanyForm(id = null) {
  const c = id ? getCompany(id) : {};

  openModal("company", id ? "Edit company" : "Add company", `
    <div class="form-grid">
      ${field("Company name *", "name", c.name)}
      ${field("Industry", "industry", c.industry)}
      ${field("Location", "location", c.location)}
      ${field("Website", "website", c.website, "url")}
      ${choice("Verification", "verification",
        ["unverified", "verified", "needs-review"],
        c.verification || "unverified")}
      ${area("Company notes", "notes", c.notes)}
    </div>`, id);
}

function openLinkContacts(companyId) {
  const company = getCompany(companyId);
  if (!company) return;

  const linked = companyContacts(companyId).map(c => c.id);
  const available = data.contacts.filter(c => !linked.includes(c.id));

  openModal("link-contacts", "Link existing contacts", `
    <p class="form-help">Select existing Rolodex cards. No duplicate contacts will be created.</p>
    <div class="relationship-list">
      ${available.length ? available.map(c => `
        <label class="linked-contact">
          <div class="record-info">
            <strong>${esc(c.name)}</strong>
            <p>${esc(c.title || "")}</p>
          </div>
          <input type="checkbox" name="linkedContactIds" value="${esc(c.id)}">
        </label>`).join("")
        : emptyState("No available contacts.", "Everyone is already linked.")}
    </div>
  `);

  $("#recordForm").onsubmit = event => {
    event.preventDefault();
    $$('input[name="linkedContactIds"]:checked').forEach(input => {
      const contact = getContact(input.value);
      if (!contact) return;
      contact.companyIds = normalizeCompanyIds(contact);
      if (!contact.companyIds.includes(companyId)) {
        contact.companyIds.push(companyId);
      }
    });
    if (!saveData()) return;
    closeModal();
    viewCompany(companyId);
    notify("Contacts linked successfully.");
  };
}

/* =========================================================
   APPLICATIONS — TRACKER
========================================================= */

function renderApplications() {
  if (detailView?.type === "application") {
    viewApplication(detailView.id);
    return;
  }

  const records = [...data.applications].sort((a, b) =>
    (b.submitted || "").localeCompare(a.submitted || "")
  );

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("YOUR CAREER JOURNEY", "Applications.",
        "Keep track of opportunities and next steps.",
        "Add application", "add-application")}
      <input class="form-control" id="applicationSearch" aria-label="Find an application"
        placeholder="Search applications..." type="search">
      <div class="record-list" id="applicationList">
        ${records.length ? records.map(applicationCard).join("")
          : emptyState("No applications yet.", "Your next opportunity starts here.")}
      </div>
    </section>`;

  $("#applicationSearch").oninput = e => {
    const q = e.target.value.toLowerCase();
    $$("#applicationList .record-card").forEach(card => {
      card.hidden = !card.textContent.toLowerCase().includes(q);
    });
  };
}

function applicationCard(a) {
  return `
    <article class="record-card" data-action="view-application" data-id="${esc(a.id)}">
      <div class="record-avatar">▣</div>
      <div class="record-info">
        ${cardButton(a.role || "Untitled position", "view-application", a.id)}
        <p>${esc(companyName(a.companyId))}</p>
        <small>${esc(a.submitted || "Date not recorded")}</small>
      </div>
      <span class="status-pill">${esc(statusLabel(a.status))}</span>
    </article>`;
}

function viewApplication(id) {
  const a = getApplication(id);
  if (!a) return;

  detailView = { type: "application", id };

  $("#mainContent").innerHTML = `
    <section class="page">
      <button class="text-button" data-action="back-list">← Back to applications</button>
      <span class="eyebrow">APPLICATION RECORD</span>
      <h1>${esc(a.role)}</h1>
      <p>${esc(companyName(a.companyId))}</p>
      <div class="detail-grid">
        ${detail("Company", companyName(a.companyId))}
        ${detail("Application date", a.submitted)}
        ${detail("Status", statusLabel(a.status))}
        ${detail("Source", a.source)}
        ${detail("Job posting", a.jobUrl)}
      </div>
      ${detail("Notes", a.notes)}
      <div class="detail-actions">
        <button class="button button-primary"
          data-action="edit-application" data-id="${esc(id)}">Edit</button>
        <button class="button button-quiet"
          data-action="delete-application" data-id="${esc(id)}">Delete</button>
      </div>
    </section>`;
}

function openApplicationForm(id = null) {
  const a = id ? getApplication(id) : {};
  const companyId = a.companyId ||
    (detailView?.type === "company" ? detailView.id : "");

  openModal("application", id ? "Edit application" : "Add application", `
    <div class="form-grid">
      ${field("Job title *", "role", a.role)}
      ${select("Company", "companyId", companyOptions(), companyId)}
      ${choice("Status", "status",
        ["interested", "applied", "interview", "offer", "rejected", "withdrawn"],
        a.status || "interested")}
      ${field("Application date", "submitted", id ? a.submitted : today(), "date")}
      ${field("Job posting URL", "jobUrl", a.jobUrl, "url")}
      ${field("Source", "source", a.source)}
      ${area("Notes", "notes", a.notes)}
    </div>`, id);
}

function companyOptions() {
  return [
    { value: "", label: "Choose a company" },
    ...data.companies.map(c => ({ value: c.id, label: c.name }))
  ];
}

/* =========================================================
   OUTREACH — CONVERSATION TRACKER
========================================================= */

function renderOutreach() {
  if (detailView?.type === "outreach") {
    viewOutreach(detailView.id);
    return;
  }

  const records = [...data.outreach].sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );

  $("#mainContent").innerHTML = `
    <section class="page">
      ${pageHeader("MEANINGFUL CONNECTIONS", "Outreach.",
        "Remember conversations, follow-ups and next steps.",
        "Add conversation", "add-outreach")}
      <input class="form-control" id="outreachSearch" aria-label="Find a conversation"
        placeholder="Search conversations..." type="search">
      <div class="record-list" id="outreachList">
        ${records.length ? records.map(outreachCard).join("")
          : emptyState("No conversations yet.",
            "Record your next email, call or meeting.")}
      </div>
    </section>`;

  $("#outreachSearch").oninput = e => {
    const q = e.target.value.toLowerCase();
    $$("#outreachList .record-card").forEach(card => {
      card.hidden = !card.textContent.toLowerCase().includes(q);
    });
  };
}

function outreachCard(o) {
  return `
    <article class="record-card" data-action="view-outreach" data-id="${esc(o.id)}">
      <div class="record-avatar">✉</div>
      <div class="record-info">
        ${cardButton(outreachContactName(o), "view-outreach", o.id)}
        <p>${esc(o.subject || o.type || "Conversation")}</p>
        <small>${esc(companyName(o.companyId))} · ${esc(o.date || "")}</small>
      </div>
      <span class="status-pill">${esc(activityLabel(o))}</span>
    </article>`;
}

function viewOutreach(id) {
  const o = getOutreach(id);
  if (!o) return;

  detailView = { type: "outreach", id };

  $("#mainContent").innerHTML = `
    <section class="page">
      <button class="text-button" data-action="back-list">← Back to outreach</button>
      <span class="eyebrow">CONVERSATION RECORD</span>
      <h1>${esc(o.subject || "Conversation")}</h1>
      <div class="detail-grid">
        ${detail("Contact", outreachContactName(o))}
        ${detail("Company", companyName(o.companyId))}
        ${detail("Date", o.date)}
        ${detail("Type", o.type)}
        ${detail("Status", activityLabel(o))}
        ${detail("Follow-up date", o.followUpDate)}
      </div>
      ${detail("Conversation notes", o.notes)}
      ${detail("Personal details to remember", o.personalNotes)}
      <div class="detail-actions">
        <button class="button button-primary"
          data-action="edit-outreach" data-id="${esc(id)}">Edit conversation</button>
        <button class="button button-quiet"
          data-action="delete-outreach" data-id="${esc(id)}">Delete</button>
      </div>
    </section>`;
}

function openOutreachForm(id = null) {
  const o = id ? getOutreach(id) : {};
  const contactId = o.contactId ||
    (detailView?.type === "contact" ? detailView.id : "");

  openModal("outreach", id ? "Edit conversation" : "Record a conversation", `
    <div class="form-grid">
      ${select("Contact", "contactId", [
        { value: "", label: "Choose a contact" },
        ...data.contacts.map(c => ({ value: c.id, label: c.name }))
      ], contactId)}
      ${select("Company", "companyId", companyOptions(), o.companyId || "")}
      ${field("Subject", "subject", o.subject)}
      ${choice("Conversation type", "type",
        ["Email", "LinkedIn", "Phone", "Video call", "Meeting", "Other"],
        o.type || "Email")}
      ${field("Date", "date", o.date || today(), "date")}
      ${choice("Status", "status",
        [...new Set([outreachStatus(o), "drafted", "sent", "received", "replied", "Follow-up needed", "completed"])],
        outreachStatus(o))}
      ${field("Follow-up date", "followUpDate", o.followUpDate, "date")}
      ${area("Conversation notes", "notes", o.notes)}
      ${area("Personal details to remember", "personalNotes", o.personalNotes,
        "Interests, important details and things to remember...")}
    </div>`, id);
}

function outreachStatus(o) {
  return o.status || ({ sent: "sent", reply: "replied", received: "received", draft: "drafted",
    note: "note", bounced: "bounced", automatic: "automatic reply", other: "completed" })[o.direction] || "sent";
}

/* The follow-up on a conversation and the one on Today are the same reminder. */
function syncOutreachFollowUp(o) {
  JuniperStore.syncFollowUp(data, o);
}

/* =========================================================
   MODAL SYSTEM
========================================================= */

function openModal(kind, title, body, id = null, options = {}) {
  const modal = $("#recordModal");
  if (!modal) return;

  modalKind = kind;
  editingId = id;

  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = body;
  $("#modalSave").hidden = options.save === false;
  $("#modalSave").textContent = options.save || "Save changes";
  $("#modalCancel").textContent = options.save === false ? "Close" : "Cancel";

  $("#recordForm").onsubmit = saveModalRecord;

  stopVoice();
  if (!modal.open) modal.showModal();

  enhanceVoiceFields($("#modalBody"));
}

function closeModal() {
  stopVoice();
  const modal = $("#recordModal");
  if (modal?.open) modal.close();

  modalKind = null;
  editingId = null;
  pendingQuickEntry = null;

  const form = $("#recordForm");
  if (form) form.onsubmit = null;
}

/* The Escape key closes the window without using a button. */
$("#recordModal")?.addEventListener("close", stopVoice);
$("#modalClose")?.addEventListener("click", closeModal);
$("#modalCancel")?.addEventListener("click", closeModal);

$("#recordModal")?.addEventListener("click", event => {
  if (event.target === $("#recordModal")) closeModal();
});

/* =========================================================
   SAVE ALL RECORD TYPES
========================================================= */

function saveModalRecord(event) {
  event.preventDefault();

  const form = $("#recordForm");
  const values = Object.fromEntries(new FormData(form).entries());

  if (modalKind === "link-contacts") return;

  if (modalKind === "contact") {
    if (!values.name.trim()) {
      notify("Please enter a contact name.");
      return;
    }

    const existing = editingId ? getContact(editingId) : null;
    const record = {
      ...(existing || {}),
      ...values,
      id: editingId || uid(),
      photo: photoTouched ? selectedPhoto : existing?.photo || "",
      companyIds: contactCompanyIds(existing, values)
    };
    ["companyPick", "companyNew", "contactPhoto"].forEach(k => delete record[k]);

    if (existing) Object.assign(existing, record);
    else data.contacts.push(record);
  }

  else if (modalKind === "company") {
    if (!values.name.trim()) {
      notify("Please enter a company name.");
      return;
    }

    const existing = editingId ? getCompany(editingId) : null;
    const record = {
      ...(existing || {}),
      ...values,
      id: editingId || uid()
    };

    if (existing) Object.assign(existing, record);
    else data.companies.push(record);
  }

  else if (modalKind === "application") {
    if (!values.role.trim()) {
      notify("Please enter a job title.");
      return;
    }

    const existing = editingId ? getApplication(editingId) : null;
    const record = {
      ...(existing || {}),
      ...values,
      id: editingId || uid()
    };

    if (existing) Object.assign(existing, record);
    else data.applications.push(record);
  }

  else if (modalKind === "outreach") {
    const existing = editingId ? getOutreach(editingId) : null;
    const oldNote = String(existing?.personalNotes || "").trim();
    const record = {
      ...(existing || {}),
      ...values,
      id: editingId || uid(),
      date: values.date || today()
    };
    /* A new status means a new direction. Otherwise what was logged stays exactly as it was. */
    if (!existing || values.status !== outreachStatus(existing)) {
      delete record.direction;
      delete record.replyNeeded;
      Object.assign(record, JuniperStore.upgradeOutreach(record));
    } else if (!existing.status) delete record.status;
    if (!existing || existing.date !== record.date) record.order = nextOrder(record.contactId, record.date);

    if (existing) data.outreach[data.outreach.indexOf(existing)] = record;
    else data.outreach.push(record);
    syncOutreachFollowUp(record);

    /* Editing a conversation updates its personal note on the contact. It never adds a second copy. */
    const contact = getContact(values.contactId);
    const note = String(values.personalNotes || "").trim();
    if (contact && note && note !== oldNote) {
      const parts = String(contact.personalNotes || "").split("\n\n");
      const at = oldNote ? parts.indexOf(oldNote) : -1;
      if (at >= 0) parts[at] = note;
      else if (!parts.includes(note)) parts.push(note);
      contact.personalNotes = parts.filter(Boolean).join("\n\n");
    }
  }

    else if (modalKind === "profile") {
    Object.keys(values).forEach(key => {
      data.profile[key] = values[key];
    });
    if (photoTouched) data.profile.photo = selectedProfilePhoto;
  }

  else return;

  const savedKind = modalKind;
  const savedDetail = detailView ? { ...detailView } : null;

  if (!saveData()) return;

  closeModal();

  if (savedDetail?.type === "contact" && savedKind !== "contact") {
    viewContact(savedDetail.id);
  } else if (savedDetail?.type === "company" && savedKind !== "company") {
    viewCompany(savedDetail.id);
  } else if (savedDetail?.type === "application" && savedKind !== "application") {
    viewApplication(savedDetail.id);
  } else if (savedDetail?.type === "outreach" && savedKind !== "outreach") {
    viewOutreach(savedDetail.id);
  } else {
    render();
  }

  notify("Saved successfully.");
}

/* =========================================================
   DELETE AND UNLINK
========================================================= */

function unlinkContact(contactId, companyId) {
  const contact = getContact(contactId);
  if (!contact) return;

  contact.companyIds = normalizeCompanyIds(contact)
    .filter(id => id !== companyId);

  if (!saveData()) return;
  viewCompany(companyId);
  notify("Contact unlinked.");
}

async function deleteRecord(collection, id) {
  const labels = {
    contacts: "contact",
    companies: "company",
    applications: "application",
    outreach: "conversation"
  };

  if (!await askFirst(collection === "contacts"
    ? "Delete this contact? Past conversations stay, with the name kept on them. Open follow-ups are closed."
    : `Delete this ${labels[collection]}?`, "Delete")) return;

  removeRecord(collection, id);
  if (!saveData()) return;
  detailView = null;
  render();
  notify("Record deleted.");
}

function removeRecord(collection, id) {
  if (collection === "companies") {
    data.contacts.forEach(c => {
      c.companyIds = normalizeCompanyIds(c).filter(x => x !== id);
    });
    data.applications.forEach(a => {
      if (a.companyId === id) a.companyId = "";
    });
    data.outreach.forEach(o => {
      if (o.companyId === id) o.companyId = "";
    });
  }

  if (collection === "contacts") {
    const name = getContact(id)?.name || "";
    data.outreach.forEach(o => {
      if (o.contactId === id) { o.contactId = ""; o.contactName = name; }
    });
    data.followUps.forEach(f => {
      if (f.contactId !== id) return;
      f.contactId = "";
      f.contactName = name;
      if (f.status === "Open") f.status = "Skipped";
    });
  }

  if (collection === "outreach") data.followUps = data.followUps.filter(f => f.outreachId !== id);

  data[collection] = data[collection].filter(x => x.id !== id);
}

/* =========================================================
   QUICK ENTRY — NATURAL LANGUAGE ORGANIZATION
========================================================= */

function processQuickEntry() {
  const input = $("#quickEntryText");
  const text = input?.value.trim();

  if (!text) {
    notify("Tell CLEO what happened first.");
    input?.focus();
    return;
  }

  pendingQuickEntry = organizeQuickEntry(text);

  const item = pendingQuickEntry;
  const target = $("#quickEntryResult");

  target.innerHTML = `
    <div class="detail-box">
      <span class="eyebrow">CLEO UNDERSTOOD</span>
      <h3>Here's what I organized.</h3>
      <p class="form-help">Change anything that is not right before you save.</p>
      <div class="form-grid" id="quickEntryReview">
        ${choice("What happened", "event", ["Job application", "Interview", "Outreach", "Conversation", "Career update"], item.event)}
        ${field("Date", "date", item.date, "date")}
        ${field("Company", "companyName", item.companyName)}
        ${field("Position", "role", item.role)}
        ${select("Person", "contactId", [{ value: "", label: "No one yet" },
          ...data.contacts.map(c => ({ value: c.id, label: c.name }))], item.contactId)}
      </div>
      <p>${esc(item.summary)}</p>
      <div class="detail-actions">
        <button class="button button-primary" id="approveQuickEntry">
          Approve and save
        </button>
        <button class="button button-quiet" id="cancelQuickEntry">
          Cancel
        </button>
      </div>
    </div>`;

  $("#approveQuickEntry").onclick = approveQuickEntry;
  $("#cancelQuickEntry").onclick = () => {
    pendingQuickEntry = null;
    target.innerHTML = "";
  };

  animateCleo("working");
}

function organizeQuickEntry(text) {
  return JuniperQuickEntry.parse(text, today(), data, R);
}

function approveQuickEntry() {
  const item = pendingQuickEntry;
  if (!item) return;
  $$("#quickEntryReview [name]").forEach(input => { item[input.name] = input.value.trim(); });
  item.date = item.date || today();

  let company = null;

  if (item.companyName) {
    company = data.companies.find(c =>
      c.name.toLowerCase() === item.companyName.toLowerCase()
    );

    if (!company) {
      company = {
        id: uid(),
        name: item.companyName,
        industry: "",
        location: "",
        website: "",
        verification: "unverified",
        notes: "Created by CLEO Quick Entry. Company details need verification."
      };
      data.companies.push(company);
    }
  }

  if (item.event === "Job application") {
    const duplicate = data.applications.find(a =>
      a.companyId === (company?.id || "") &&
      (a.role || "").toLowerCase() === (item.role || "").toLowerCase() &&
      a.status === "applied"
    );

    if (!duplicate) {
      data.applications.push({
        id: uid(),
        role: item.role || "Position not specified",
        companyId: company?.id || "",
        status: "applied",
        submitted: item.date,
        source: "CLEO Quick Entry",
        notes: item.summary
      });
    }
  } else {
    data.outreach.push({
      id: uid(),
      contactId: item.contactId || "",
      companyId: company?.id || "",
      subject: item.event,
      type: item.type,
      date: item.date,
      direction: item.event === "Outreach" ? item.direction : "other",
      order: nextOrder(item.contactId || "", item.date),
      notes: item.summary,
      personalNotes: ""
    });
  }

  if (!saveData()) return;

  pendingQuickEntry = null;
  renderHome();
  notify("CLEO organized your update successfully.");
  animateCleo("celebrate");
}

/* =========================================================
   VOICE INPUT — MICROPHONE
========================================================= */

function speechSupported() {
  return "SpeechRecognition" in window ||
    "webkitSpeechRecognition" in window;
}

const VOICE_ERRORS = {
  "not-allowed": "The microphone is blocked. Allow it in your browser settings, or type instead.",
  "service-not-allowed": "Speech is turned off on this device. Use the microphone on your keyboard, or type instead.",
  "audio-capture": "No microphone was found. You can type instead.",
  "network": "Speech needs a connection. Your words so far are kept. You can type the rest.",
  "no-speech": "Nothing was heard. Tap the microphone to try again, or type instead."
};

function stopVoice() {
  if (activeRecognition) activeRecognition.stop();
}

function startVoiceInput(target) {
  const wrapper = target.parentElement;
  const status = $(".voice-status", wrapper), discard = $(".voice-discard", wrapper), button = $(".cleo-mic", wrapper);
  const say = text => { status.textContent = text; status.hidden = !text; };
  if (!speechSupported()) {
    say("Speaking does not work in this browser. Use the microphone on your keyboard, or type instead.");
    return;
  }

  stopVoice();

  const Recognition = window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  const recognition = new Recognition();
  activeRecognition = recognition;

  recognition.lang = navigator.language || "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;

  const original = target.value;
  const name = button.dataset.name;
  let finalText = "", problem = "", dropped = false;
  const show = on => {
    button.classList.toggle("recording", on);
    button.textContent = on ? "■" : "🎙";
    button.setAttribute("aria-label", on ? "Stop listening" : name);
    button.title = on ? "Stop listening" : "Speak instead of typing";
    if (!on && document.activeElement === discard) button.focus();
    discard.hidden = !on;
  };

  recognition.onresult = event => {
    if (dropped) return;
    let interim = "";

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const phrase = event.results[i][0].transcript;
      if (event.results[i].isFinal) finalText += phrase + " ";
      else interim += phrase;
    }

    target.value = [original, finalText, interim]
      .filter(Boolean).join(" ").trim();

    target.dispatchEvent(new Event("input", { bubbles: true }));
  };

  recognition.onerror = event => {
    if (event.error === "aborted") return;
    problem = VOICE_ERRORS[event.error] || "The microphone stopped. Your words so far are kept. You can type instead.";
  };

  discard.onclick = () => {
    dropped = true;
    target.value = original;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    recognition.stop();
  };

  recognition.onend = () => {
    show(false);
    say(problem || (dropped ? "Discarded." : finalText ? "Stopped. Check the words before you save." : "Stopped."));
    if (activeRecognition === recognition) activeRecognition = null;
  };

  try {
    recognition.start();
    show(true);
    say("Listening. Tap the square to stop.");
  } catch (error) {
    activeRecognition = null;
    show(false);
    say("The microphone could not start. Try again, or type instead.");
  }
}

function enhanceVoiceFields(root = document) {
  if (!root) return;

  $$("textarea, input[type='text'], input[type='search']", root)
    .forEach(target => {
      if (target.dataset.voiceEnhanced ||
          target.disabled || target.readOnly) return;

      target.dataset.voiceEnhanced = "true";

      const wrapper = document.createElement("div");
      wrapper.className = "cleo-voice-wrapper";

      target.parentNode.insertBefore(wrapper, target);
      wrapper.appendChild(target);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "cleo-mic";
      button.textContent = "🎙";
      button.title = "Speak instead of typing";
      const label = target.getAttribute("aria-label") || wrapper.parentNode.closest?.("label")?.firstChild?.textContent.trim() ||
        (target.id === "quickEntryText" ? "what happened" : "this field");
      button.dataset.name = "Speak instead of typing: " + label.replace(/\s*\*$/, "");
      button.setAttribute("aria-label", button.dataset.name);

      button.onclick = () => {
        if (activeRecognition) {
          activeRecognition.stop();
          activeRecognition = null;
          return;
        }
        startVoiceInput(target);
      };

      wrapper.appendChild(button);
      wrapper.insertAdjacentHTML("beforeend", `<button type="button" class="text-button voice-discard" hidden>Discard</button>
        <span class="voice-status" role="status" hidden></span>`);
    });
}

/* =========================================================
   CLEO — GIF ANIMATION SYSTEM
   Rotates through the approved artwork in /assets.
   Keeps the existing application and saved workspace data.
========================================================= */

const CLEO_GIFS = [
  "Cleo Chases the Rolling Yarn.gif",
  "Cleo’s Cozy Back-Rolling Moments-6.gif",
  "Cleo’s Cozy Belly-Up Nap-9.gif",
  "Cleo’s Cozy Coding Collage.gif",
  "Cleo’s Cozy Desk Adventures-2.gif",
  "Cleo’s Cozy Desk Mouse Adventure-3.gif",
  "Cleo’s Cozy Desk Roll Animation-4.gif",
  "Cleo’s Cozy Rolling Cat Animation-12.gif",
  "Cleo’s Cozy Rolling Nap Animation-7.gif",
  "Cleo’s Cozy Study Adventures-10.gif",
  "Cleo’s Cozy Typing Animation-8.gif",
  "Cleo’s Cozy Workspace Adventures-5.gif",
  "Cleo’s Cozy Yarn-Time Adventure-1.gif",
  "Cleo’s Playful Yarn Chase Animation.gif",
  "Cleo’s Purple Yarn Adventure.gif",
  "Cleo’s Purple Yarn Chase.gif"
];

const CLEO_GIF_GROUPS = {
  working: [
    "Cleo’s Cozy Coding Collage.gif",
    "Cleo’s Cozy Desk Adventures-2.gif",
    "Cleo’s Cozy Study Adventures-10.gif",
    "Cleo’s Cozy Typing Animation-8.gif",
    "Cleo’s Cozy Workspace Adventures-5.gif"
  ],
  playing: [
    "Cleo Chases the Rolling Yarn.gif",
    "Cleo’s Cozy Desk Mouse Adventure-3.gif",
    "Cleo’s Cozy Desk Roll Animation-4.gif",
    "Cleo’s Cozy Yarn-Time Adventure-1.gif",
    "Cleo’s Playful Yarn Chase Animation.gif",
    "Cleo’s Purple Yarn Adventure.gif",
    "Cleo’s Purple Yarn Chase.gif"
  ],
  relaxing: [
    "Cleo’s Cozy Back-Rolling Moments-6.gif",
    "Cleo’s Cozy Belly-Up Nap-9.gif",
    "Cleo’s Cozy Rolling Cat Animation-12.gif",
    "Cleo’s Cozy Rolling Nap Animation-7.gif"
  ]
};

let cleoActivityTimeout = null;
let lastCleoGif = "";
let cleoGifImage = null;

function getCleoImage() {
  const avatar = $("#cleoAvatar");
  if (!avatar) return null;

  if (avatar.tagName === "IMG") return avatar;
  return avatar.querySelector("img");
}

function cleoAssetPath(filename) {
  return "assets/" + encodeURIComponent(filename);
}

function chooseCleoGif(group = "all") {
  const candidates = group === "all"
    ? CLEO_GIFS
    : (CLEO_GIF_GROUPS[group] || CLEO_GIFS);

  if (!candidates.length) return "";

  let choices = candidates.filter(name => name !== lastCleoGif);
  if (!choices.length) choices = candidates;

  const selected = choices[Math.floor(Math.random() * choices.length)];
  lastCleoGif = selected;
  return selected;
}

function showCleoGif(group = "all") {
  const image = getCleoImage();
  if (!image) return;

  cleoGifImage = image;
  const filename = chooseCleoGif(group);
  if (!filename) return;

  image.src = cleoAssetPath(filename);
  image.alt = "Cleo";
}

function installCleoAnimations() {
  if (!$("#cleoAnimationStyles")) {
    const style = document.createElement("style");
    style.id = "cleoAnimationStyles";

    style.textContent = `
      .cleo-animated {
        transform-origin: center bottom;
        animation: cleoIdle 4s ease-in-out infinite;
      }

      .cleo-animated.working {
        animation: cleoWorking .55s ease-in-out infinite alternate;
      }

      .cleo-animated.celebrate {
        animation: cleoCelebrate .7s ease-in-out 3;
      }

      .cleo-animated.mischievous {
        animation: cleoMischief 1.4s ease-in-out;
      }

      .cleo-animated.playing {
        animation: cleoPlaying 1.2s ease-in-out;
      }

      @keyframes cleoIdle {
        0%,100% { transform: translateY(0) rotate(0); }
        50% { transform: translateY(-4px) rotate(2deg); }
      }

      @keyframes cleoWorking {
        from { transform: translateY(0) rotate(-2deg); }
        to { transform: translateY(2px) rotate(2deg); }
      }

      @keyframes cleoCelebrate {
        0%,100% { transform: translateY(0) scale(1); }
        50% { transform: translateY(-14px) scale(1.08); }
      }

      @keyframes cleoMischief {
        0%,100% { transform: rotate(0); }
        25% { transform: rotate(-12deg) translateY(-4px); }
        50% { transform: rotate(12deg); }
        75% { transform: rotate(-8deg); }
      }

      @keyframes cleoPlaying {
        0%,100% { transform: translateX(0) rotate(0); }
        25% { transform: translateX(-10px) rotate(-8deg); }
        75% { transform: translateX(10px) rotate(8deg); }
      }

      .cleo-mic {
        border: 0;
        background: transparent;
        cursor: pointer;
        padding: 8px;
        font-size: 17px;
        border-radius: 50%;
      }

      .cleo-mic.recording {
        background: #f4d6d6;
        color: #a32222;
        animation: cleoPulse 1s infinite;
      }

      @keyframes cleoPulse {
        50% { opacity: .45; }
      }

      .cleo-voice-wrapper {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        width: 100%;
        gap: 6px;
      }

      .cleo-voice-wrapper textarea,
      .cleo-voice-wrapper input {
        flex: 1;
        min-width: 0;
      }

      @media (prefers-reduced-motion: reduce) {
        .cleo-animated,
        .cleo-mic.recording {
          animation: none !important;
        }
      }
    `;

    document.head.appendChild(style);
  }

  const avatar = $("#cleoAvatar");
  if (avatar) avatar.classList.add("cleo-animated");
}

function animateCleo(state = "idle") {
  const avatar = $("#cleoAvatar");
  if (!avatar) return;

  avatar.classList.remove(
    "working", "celebrate", "mischievous", "playing"
  );

  if (state === "working") {
    showCleoGif("working");
  } else if (state === "playing" || state === "celebrate") {
    showCleoGif("playing");
  } else if (state === "mischievous") {
    showCleoGif("all");
  }

  if (state !== "idle") {
    avatar.classList.add(state);

    setTimeout(() => {
      avatar.classList.remove(state);
    }, 2500);
  }
}

function randomCleoActivity() {
  if (document.hidden) return;

  const activity = ["mischievous", "playing"][
    Math.floor(Math.random() * 2)
  ];

  showCleoGif("all");
  animateCleo(activity);
}

function scheduleCleoActivity() {
  if (cleoActivityTimeout) clearTimeout(cleoActivityTimeout);

  // Cleo changes scenes at a relaxed, slightly unpredictable interval.
  const nextChange = 15000 + Math.floor(Math.random() * 10001);

  cleoActivityTimeout = setTimeout(() => {
    if (!document.hidden) randomCleoActivity();
    scheduleCleoActivity();
  }, nextChange);
}

function startCleoActivities() {
  if (cleoActivityTimeout) clearTimeout(cleoActivityTimeout);

  showCleoGif("all");
  scheduleCleoActivity();
}

/* =========================================================
   INITIALIZE CLEO
========================================================= */

function initializeCleo() {
  installProfileNavigation();
  installCleoAnimations();

  const theme = browserStorage.getItem(THEME_KEY);
  const app = $("#app");
  const themeSelect = $("#themeSelect");

  if (theme && app) app.dataset.theme = theme;

  if (themeSelect && app) {
    themeSelect.value = app.dataset.theme || "forest";

    themeSelect.addEventListener("change", () => {
      app.dataset.theme = themeSelect.value;
      browserStorage.setItem(THEME_KEY, themeSelect.value);
    });
  }

  render();
  showNotice();
  watchFocus();
  startCleoActivities();

  console.log("CLEO initialized successfully.");
}

document.addEventListener("DOMContentLoaded", initializeCleo);
