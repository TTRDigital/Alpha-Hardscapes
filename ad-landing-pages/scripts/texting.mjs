// The two texting boxes on the form (TTR-5061), both optional and unticked. Same words as on the main site (Alpha-Version-3, lib/forms.ts):
// change both together. They're kept in code, not in the page content, because the "yes" on a lead means exactly these words.
// Two boxes, because Twilio wants offers agreed to apart from other texts (error 30913), and links beside the words (30564).
// They come after the button on purpose: visitors from an ad see the same short form, and an empty box is a valid answer.
export const SMS_CONSENT = "By checking this box, I agree to receive text messages about my project, appointments and quotes from Alpha Hardscapes at the mobile number I entered. Consent is not a condition of any purchase. Message frequency varies. Message and data rates may apply. Reply STOP to cancel or HELP for help. We do not share mobile numbers with third parties for marketing.";
export const SMS_MARKETING_CONSENT = "By checking this box, I agree to receive occasional marketing text messages, such as offers, from Alpha Hardscapes at the mobile number I entered. Consent is not a condition of any purchase. Message frequency varies. Message and data rates may apply. Reply STOP to cancel or HELP for help.";

const link = (path, label) => `<a href="https://alphahardscapes.com/${path}/" target="_blank" rel="noopener">${label}</a>`;
const box = (name, words) => `<label class="sms"><input type="checkbox" name="${name}"><span>${words} See our ${link("privacy-policy", "Privacy Policy")} and ${link("terms-and-conditions", "Terms")}.</span></label>`;
export const textingBoxes = `${box("sms_consent", SMS_CONSENT)}
        ${box("sms_marketing_consent", SMS_MARKETING_CONSENT)}`;
