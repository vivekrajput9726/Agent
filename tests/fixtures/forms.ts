/** Synthetic job pages and application forms modelled on common ATS markup. Fictional company. */
const jobHeader = `<h1 class="app-title">Frontend Engineer</h1><div class="company-name">at Acme Software</div><div class="location">Bengaluru, India</div><div id="content"><p>React, TypeScript, Next.js.</p></div>`;

export const greenhouseLikeForm = (opts: { expectedCtc?: boolean; consent?: boolean } = {}) => `<!doctype html><html><body>
${jobHeader}
<form id="application_form" action="/submit" method="post">
  <div class="field"><label for="first_name">First Name *</label><input id="first_name" name="job_application[first_name]" type="text" required></div>
  <div class="field"><label for="last_name">Last Name *</label><input id="last_name" name="job_application[last_name]" type="text" required></div>
  <div class="field"><label for="email">Email *</label><input id="email" name="job_application[email]" type="email" required></div>
  <div class="field"><label for="phone">Phone</label><input id="phone" name="job_application[phone]" type="tel"></div>
  <div class="field"><label for="resume">Resume/CV *</label><input id="resume" name="resume" type="file" required></div>
  <div class="field"><label for="cover">Cover Letter</label><input id="cover" name="cover_letter" type="file"></div>
  <div class="field"><label for="q1">LinkedIn Profile</label><input id="q1" name="q1" type="text"></div>
  <div class="field"><label for="q2">What is your notice period? *</label><input id="q2" name="q2" type="text" required></div>
  <div class="field"><label for="q3">How did you hear about this job?</label><select id="q3" name="q3"><option value="">Please select</option><option>LinkedIn</option><option>Company website</option><option>Referral</option></select></div>
  <fieldset><legend>Are you willing to relocate? *</legend>
    <label><input type="radio" name="q4" value="1" required> Yes</label><label><input type="radio" name="q4" value="0"> No</label></fieldset>
  ${opts.expectedCtc ? `<div class="field"><label for="q5">Expected CTC (LPA) *</label><input id="q5" name="q5" type="text" required></div>` : ""}
  <div class="field"><label for="gender">Gender</label><select id="gender" name="gender"><option value="">Select</option><option>Male</option><option>Female</option><option>Decline to self-identify</option></select></div>
  ${opts.consent ? `<div class="field"><label><input type="checkbox" name="consent" required> I certify that the information provided is true and correct and agree to the privacy policy *</label></div>` : ""}
  <button type="submit" id="submit_app">Submit Application</button>
</form></body></html>`;

export const captchaPage = `<!doctype html><html><body>${jobHeader}<div class="g-recaptcha" data-sitekey="x" style="width:300px;height:80px">captcha</div><p>Please verify you are a human</p></body></html>`;
export const closedPage = `<!doctype html><html><body><h1>Frontend Engineer</h1><p>Acme Software</p><p>This job is no longer accepting applications.</p></body></html>`;
export const otherJobPage = `<!doctype html><html><body><h1>Senior Data Scientist</h1><p>Globex Corp</p><form><input type="file"><input name="a"><input name="b"></form></body></html>`;

export const thankYouPage = `<!doctype html><html><body><h1>Thank you for applying!</h1><p>Your application has been received. Application ID: GH-48213.</p></body></html>`;
export const silentPage = `<!doctype html><html><body><h1>Acme Software careers</h1><p>Explore our open roles.</p></body></html>`;
/** Form whose submit shows a validation error instead of submitting. */
export const erroringForm = greenhouseLikeForm().replace('<form id="application_form" action="/submit" method="post">', '<form id="application_form" onsubmit="event.preventDefault(); document.getElementById(\'err\').textContent=\'Please enter a valid phone number\'; document.getElementById(\'phone\').setAttribute(\'aria-invalid\',\'true\');"><div id="err" class="error" role="alert"></div>');
