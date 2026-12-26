"use strict";
/* Made-up people for trying Juniper. Two users in different fields, so nothing
   can quietly depend on one person's life. Never mixed with a real workspace. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JuniperSamples = api;
})(typeof self !== "undefined" ? self : this, function () {
  const USERS = {
    nurse: {
      label: "Dana, nurse case manager",
      profile: { name: "Dana Whitlock", preferredName: "Dana", location: "Columbus, Ohio",
        careerHistory: "Hospital nurse, then case management", targetRoles: "Clinical implementation, care management",
        industries: "Healthcare technology", workArrangement: "Remote", salaryTarget: "$95,000", dealbreakers: "Night shifts" },
      settings: {},
      companies: ["Larkspur Health", "Tamarind Care", "Bluefin Analytics", "Copperleaf Clinics"],
      industry: "Healthcare",
      people: [
        ["Marisol Tate", "Clinical implementation lead", 0, "Responded", "Medium", "Has a rescue greyhound named Biscuit.", "Manages the rollout team. Was a nurse first."],
        ["Owen Park", "Talent partner", 1, "Conversation active", "Medium", "Training for a spring half marathon.", "Prefers short emails."],
        ["Priyanka Rao", "Director of care management", 2, "Interview scheduled", "Medium", "Grew up in Cleveland.", "Asked about discharge planning."],
        ["Leo Fontaine", "Recruiter", 3, "Awaiting response", "Low", "", "Handles nursing roles."],
        ["Harriet Boyd", "Product manager", 0, "Awaiting response", "Medium", "Bakes sourdough.", "Met at a webinar."],
        ["Samir Haddad", "Nurse informaticist", 1, "Conversation active", "Medium", "Two kids in soccer.", "Offered to review a resume."],
        ["Joy Lindqvist", "Care coordinator", 3, "Awaiting response", "Low", "", "Former coworker."],
        ["Front desk", "General contact", 2, "Needs reconciliation", "Low", "", ""],
        ["Calvin Moss", "Agency recruiter", 3, "Do not contact", "Low", "", "Asked not to be contacted."]
      ],
      topics: ["Implementation role", "Conference panel"], task: "Send the discharge planning example"
    },
    teacher: {
      label: "Marcus, high school teacher",
      profile: { name: "Marcus Oyelaran", preferredName: "Marcus", location: "Tucson, Arizona",
        careerHistory: "High school science teacher", targetRoles: "Instructional design, museum education",
        industries: "Education, museums", workArrangement: "Hybrid", salaryTarget: "$72,000", dealbreakers: "More than 20 percent travel" },
      settings: { noReplyDays: 10 },
      companies: ["Saguaro Science Museum", "Paperkite Learning", "Mesa Ridge Schools", "Northstar Courseware"],
      industry: "Education",
      people: [
        ["Beatriz Colón", "Education director", 0, "Responded", "Medium", "Collects old field guides.", "Runs the summer program."],
        ["Theo Nakamura", "Learning designer", 1, "Conversation active", "Medium", "Plays in a jazz trio.", "Shared a sample portfolio."],
        ["Ingrid Sol", "Hiring manager", 3, "Interview scheduled", "Medium", "New puppy named Comet.", "Wants to see a lesson built for adults."],
        ["Paul Achterberg", "Recruiter", 1, "Awaiting response", "Low", "", "Contract roles."],
        ["Lena Whitfield", "Curriculum lead", 2, "Awaiting response", "Medium", "Marathon knitter.", "Met at a district workshop."],
        ["Dev Malhotra", "Exhibit developer", 0, "Conversation active", "Medium", "Restores bicycles.", "Can introduce the design team."],
        ["Rosa Kim", "Assistant principal", 2, "Awaiting response", "Low", "", "Reference."],
        ["Info inbox", "General contact", 3, "Needs reconciliation", "Low", "", ""],
        ["Grant Ellery", "Sales recruiter", 1, "Closed", "Low", "", "Role was filled."]
      ],
      topics: ["Design role", "Workshop invitation"], task: "Send the sample lesson"
    }
  };

  function build(key, today, R) {
    const u = USERS[key], day = n => R.addDays(today, n), id = (kind, n) => `${key}-${kind}${n}`;
    const d = { user: { id: "sample-" + key }, profile: { ...u.profile }, settings: { ...u.settings }, contacts: [], companies: [],
      applications: [], outreach: [], followUps: [], suggestions: [], connections: [] };
    u.companies.forEach((name, i) => d.companies.push({ id: id("co", i), name, industry: u.industry, location: "", website: "", verification: "unverified", notes: "Made-up company." }));
    u.people.forEach(([name, title, co, status, priority, personalNotes, notes], i) => d.contacts.push({ id: id("p", i), name, title,
      companyIds: [id("co", co)], status, priority, personalNotes, notes, email: name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").replace(/ /g, ".") + "@example.com" }));
    d.contacts[0].companyIds.push(id("co", 2));
    d.contacts[7].whatToCheck = "Email bounced. A working address is needed";
    let n = 0;
    const act = (p, ago, time, type, direction, subject, notes, more = {}) => d.outreach.push({ id: id("a", n++), contactId: id("p", p),
      companyId: d.contacts[p].companyIds[0], date: day(-ago), time, type, direction, subject, notes, topic: "", ...more });
    act(0, 23, "09:10", "Email", "sent", "Introduction", "Asked how the team is set up.");
    act(0, 22, "14:05", "Email", "reply", "Re: Introduction", "Explained the team and suggested staying in touch.");
    act(0, 9, "10:00", "Email", "sent", u.topics[0], "Asked about the open role.");
    act(0, 5, "08:30", "Email", "sent", u.topics[1], "Offered to join the event.", { topic: u.topics[1] });
    act(0, 1, "16:20", "Email", "reply", "Re: " + u.topics[0], "Wants to know when a call would work.");
    act(1, 12, "11:00", "Email", "sent", "Checking in", "Asked whether the opening is still active.");
    act(1, 10, "09:45", "Email", "reply", "Re: Checking in", "It is. Asked for a call this week.");
    act(1, 9, "13:00", "Call", "other", "First call", "Good talk. Promised to follow up.");
    act(2, 6, "15:00", "Email", "received", "Interview invitation", "Sent times for a video interview.");
    act(2, 6, "16:10", "Email", "sent", "Re: Interview invitation", "Chose a time.");
    act(3, 19, "10:30", "Email", "sent", "Resume", "Sent a resume for the open role.");
    act(4, 3, "12:15", "LinkedIn", "sent", "Hello", "Mentioned the webinar.");
    act(5, 24, "09:00", "Meeting", "other", "Coffee", "Offered to review a resume.");
    act(6, 30, "17:00", "Email", "sent", "Catching up", "Asked about the team.");
    act(7, 8, "", "Email", "bounced", "Hello", "The email came back.");
    act(8, 40, "", "Email", "received", "Old role", "Asked to stop.", { replyNeeded: false });
    d.contacts[6].nextReviewDate = day(12);
    const follow = (p, due, action, why) => d.followUps.push({ id: id("f", d.followUps.length), contactId: id("p", p), due: day(due), action, why, status: "Open" });
    follow(1, -1, "Call back about the opening", "Promised on the call");
    follow(2, 0, u.task, "Useful before the interview");
    d.applications.push({ id: id("app", 0), role: u.topics[0], companyId: id("co", 0), status: "interview", submitted: day(-15), source: "Made-up record", notes: "" });
    return d;
  }
  return { USERS, build };
});
