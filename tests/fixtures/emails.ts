import type { MailMessage } from "@/integrations/email/types";

/**
 * Synthetic alert emails modelled on the general structure of job-alert emails (card per job with a
 * tracked link, title, company, location). Real layouts vary and change; the parser is anchored on
 * job URL patterns. Re-check against real alerts once a mailbox is connected.
 */
export const linkedinAlert: MailMessage = {
  messageId: "<li-1@example>", from: "LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>", subject: "React Developer: new jobs", date: "2026-12-06T03:00:00Z", text: null,
  html: `<table><tr><td>
    <a href="https://www.linkedin.com/comm/jobs/view/4123456789/?trackingId=abc&amp;refId=xyz">React.js Developer</a>
    <p>Globex Technologies</p><p>Ahmedabad, Gujarat, India (Hybrid)</p><p>Actively recruiting</p>
    <a href="https://www.linkedin.com/comm/jobs/view/4123456789/?trackingId=abc">View job</a>
  </td></tr><tr><td>
    <a href="https://www.linkedin.com/comm/jobs/view/4123456790/?trackingId=def">Frontend Software Engineer</a>
    <p>Initech</p><p>India (Remote)</p>
  </td></tr><tr><td><a href="https://www.linkedin.com/comm/jobs/search?keywords=react">See all jobs</a></td></tr></table>`,
};

export const naukriAlert: MailMessage = {
  messageId: "<nk-1@example>", from: "Naukri <info@naukri.com>", subject: "Jobs matching your profile", date: "2026-12-06T04:00:00Z", text: null,
  html: `<div><a href="https://click.naukri.com/track?url=https%3A%2F%2Fwww.naukri.com%2Fjob-listings-next-js-developer-umbrella-corp-pune-3-to-6-years-061226500123">Next.js Developer</a>
  <div>Umbrella Corp</div><div>3-6 Yrs</div><div>12-18 Lacs PA</div><div>Pune</div></div>`,
};

export const indeedAlert: MailMessage = {
  messageId: "<in-1@example>", from: "Indeed <alert@indeed.com>", subject: "Software Developer jobs", date: "2026-12-06T05:00:00Z", text: null,
  html: `<a href="https://in.indeed.com/rc/clk?jk=0123456789abcdef&amp;from=ja&amp;tk=1">Software Developer - React</a><br>Hooli India<br>Hyderabad, Telangana<br>₹10,00,000 - ₹15,00,000 a year`,
};
