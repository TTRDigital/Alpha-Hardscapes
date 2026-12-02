/**
 * Service cards as a stack on phones (TTR review, Dec 2026): instead of the
 * one-card Slick slider with arrows, the cards of a service slider pile up as
 * you scroll, like the services on the Capital Investment site. Each card
 * sticks under the header a little lower than the one before; the card
 * underneath shrinks slightly and darkens as the next one slides over it.
 *
 * - Phones only (under 768 px). Tablets and desktops keep the slider.
 * - Only the service sliders (`.service-block-wrap`, `.design-overlap-block-slider-wrapper`),
 *   and not on the Google Ads landing pages (Elementor canvas template).
 * - A stack whose cards are too tall for the screen keeps its slider, so no
 *   text is ever hidden under the next card.
 * - The wrapper keeps its class (its card styles depend on it). The theme still
 *   builds the slider; on phones it is then taken apart with Slick's own
 *   "unslick" (the original cards come back) and stacked, or rebuilt with the
 *   theme's settings when the cards do not fit.
 */

const SLIDERS = ".service-block-wrap,.design-overlap-block-slider-wrapper";
const HAS_SLIDER = /class="[^"]*\b(?:service-block-wrap|design-overlap-block-slider-wrapper)\b(?![-\w])/;

const CSS = `<style id="ah-stack-css">
@media (max-width:767px){
.ah-stack{display:flex!important;flex-direction:column!important;flex-wrap:nowrap!important;gap:18px;padding-bottom:8px}
.ah-stack>.ah-card{position:sticky;top:calc(var(--ah-top,57px) + var(--ah-i)*14px);width:100%!important;max-width:100%!important;min-height:var(--ah-h,auto);margin:0!important;transform-origin:50% 0;will-change:transform;border-radius:22px;background:var(--ah-bg,#fff);box-shadow:0 2px 6px rgba(21,26,34,.06),0 24px 48px -24px rgba(21,26,34,.45)}
.ah-stack>.ah-card::after{content:"";position:absolute;inset:0;background:#000;opacity:var(--ah-shade,0);pointer-events:none;border-radius:inherit;z-index:5}
.ah-stack-clip{overflow-x:clip!important;overflow-y:visible!important}
}
</style>`;

/* Runs after the theme script has set up its sliders (jQuery ready): on phones each
   service slider is taken apart with Slick's own "unslick" and its cards stacked. */
const SCRIPT = `<script id="ah-stack-js">(function(){
if(!window.matchMedia||!matchMedia("(max-width: 767px)").matches)return;
function run(){
var jq=window.jQuery,header=document.querySelector("header.elementor-location-header > .e-con, header.elementor-location-header");
var hb=0;if(header){var r=header.getBoundingClientRect();hb=r.top<=0&&r.bottom>0?r.bottom:header.offsetHeight}
var top=Math.round(Math.min(hb||45,90))+12,stacks=[];
[].forEach.call(document.querySelectorAll(${JSON.stringify(SLIDERS)}),function(w){
 var opts=w.slick&&w.slick.originalSettings;
 if(jq&&w.slick){try{jq(w).slick("unslick")}catch(e){return}}
 var cards=[].filter.call(w.children,function(c){return c.nodeType===1});
 function restore(){w.classList.remove("ah-stack");cards.forEach(function(c){c.classList.remove("ah-card");c.style.removeProperty("--ah-i")});if(jq&&opts){try{jq(w).slick(opts)}catch(e){}}}
 if(cards.length<2){restore();return}
 w.classList.add("ah-stack");cards.forEach(function(c,i){c.classList.add("ah-card");c.style.setProperty("--ah-i",i)});
 var bg=getComputedStyle(cards[0]).backgroundColor;if(bg&&bg!=="rgba(0, 0, 0, 0)"&&bg!=="transparent")w.style.setProperty("--ah-bg",bg);
 var max=0;cards.forEach(function(c){max=Math.max(max,c.offsetHeight)});
 if(!max||max>window.innerHeight-top-24-cards.length*14){restore();return}
 w.style.setProperty("--ah-h",max+"px");w.style.setProperty("--ah-top",top+"px");
 for(var a=w.parentElement;a&&a!==document.body;a=a.parentElement){var o=getComputedStyle(a);if(o.overflow!=="visible"||o.overflowX!=="visible"||o.overflowY!=="visible")a.classList.add("ah-stack-clip");if(/\\be-parent\\b/.test(a.className))break}
 stacks.push(cards);
 addEventListener("load",function(){var m=0;w.style.removeProperty("--ah-h");cards.forEach(function(c){m=Math.max(m,c.offsetHeight)});w.style.setProperty("--ah-h",m+"px")})});
if(!stacks.length)return;
var ticking=false;function frame(){ticking=false;stacks.forEach(function(cards){for(var i=0;i<cards.length-1;i++){var c=cards[i],r=c.getBoundingClientRect(),n=cards[i+1].getBoundingClientRect(),p=1-(n.top-r.top-14)/Math.max(r.height,1);p=p<0?0:p>1?1:p;c.style.transform=p?"scale("+(1-p*.06).toFixed(4)+")":"";c.style.setProperty("--ah-shade",(p*.28).toFixed(3))}})}
function onScroll(){if(!ticking){ticking=true;requestAnimationFrame(frame)}}
addEventListener("scroll",onScroll,{passive:true});addEventListener("resize",onScroll);onScroll()}
document.addEventListener("DOMContentLoaded",function(){if(window.jQuery)window.jQuery(run);else run()});
})();</script>`;

export function serviceStack(html: string): string {
  const bodyAt = html.indexOf("<body");
  if (bodyAt < 0 || !HAS_SLIDER.test(html)) return html;
  const bodyTag = html.slice(bodyAt, html.indexOf(">", bodyAt));
  if (/elementor_canvas/.test(bodyTag)) return html;
  // Function replacers: the script contains "$" sequences that String.replace would expand.
  return html.replace("</head>", () => `${CSS}</head>`).replace("</body>", () => `${SCRIPT}</body>`);
}
