/**
 * Conversion events TTR OS counts in Google Analytics 4 (TTR-3457, TTR-3566), next to the container's own events
 * (phone_click and the form *_submit events stay as they are, they are key events already):
 * - phone_call_click: the first tap on any tel: link in a page view (a second tap on the same page is the same call).
 * - generate_lead: one per form the server accepted. Elementor fires submit_success only on a success answer from
 *   /wp-admin/admin-ajax.php, which says success only after the lead was delivered (a robot, a blocked or a failed send
 *   gets success: false), so those are never counted.
 * GA4 is loaded by the Tag Manager container (its Google tag for GA4_ID). A plain dataLayer event does not reach GA4 there,
 * but a gtag command with send_to does (checked on the live site, Dec 7), so the events go out as gtag commands queued in
 * dataLayer: they are sent once the container loads on the first interaction. No number, name or other personal data.
 */
export const GA4_ID = "G-M4EQ0CHFG6";

export const CONVERSION_SCRIPT =
  `<script>(function(){var G="${GA4_ID}";function ev(n,p){try{window.dataLayer=window.dataLayer||[];p.send_to=G;(function(){window.dataLayer.push(arguments)})("event",n,p)}catch(e){}}` +
  `var tapped=false;document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href^="tel:"]');` +
  `if(!a||tapped)return;tapped=true;ev("phone_call_click",{page_path:location.pathname})},true);` +
  `var n=0,t=setInterval(function(){var j=window.jQuery;if(j){clearInterval(t);` +
  `j(document).on("submit_success",".elementor-form",function(){ev("generate_lead",{form_name:this.getAttribute("name")||"",page_path:location.pathname})})}` +
  `else if(++n>150)clearInterval(t)},200)})();</script>`;
