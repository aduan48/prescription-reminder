const heart = (x, y) => `<path class="heart" d="M${x} ${y}c-5-9-18-3-11 7l11 11 11-11c7-10-6-16-11-7z"/>`;

// A Bengal's coat: broken dark rings around a rust centre.
const rosette = (x, y, r = 5) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#b8702c" stroke="#4a2a14" stroke-width="3.2" stroke-dasharray="${r * 1.6} ${r * .5}"/>`;
const spot = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="2" fill="#4a2a14"/>`;

/** The Bengal's room. style.css picks the cat's mood from the .due and .yay classes. */
export const room = night => `<svg class="room ${night ? "night" : ""}" viewBox="0 -14 350 259" aria-hidden="true">
<path class="wall" d="M0-14h350v196H0z"/><path class="floor" d="M0 182h350v63H0z"/>
<path class="skirting" d="M0 177h350v7H0z"/><path class="boards" d="M0 204h350M0 226h350"/>
<rect class="glass" x="222" y="62" width="96" height="76" rx="10"/>
<g class="day"><circle cx="296" cy="83" r="11" fill="#ffd25e"/><path d="M234 112a10 10 0 0 1 18-6 9 9 0 0 1 15 6z" fill="#fff"/></g>
<g class="dark"><path d="M301 74a13 13 0 1 0 6 20 11 11 0 0 1-6-20z" fill="#ffe9a8"/><g fill="#fff"><circle cx="238" cy="80" r="2"/><circle cx="258" cy="96" r="1.6"/><circle cx="247" cy="116" r="1.8"/></g></g>
<path class="frame" d="M270 62v76M222 100h96"/><rect class="frame" x="222" y="62" width="96" height="76" rx="10"/>
<g class="plant"><path d="M306 180c-3-22-22-26-24-30 14-2 22 8 24 18 0-16 6-28 18-32 2 16-6 30-14 44z" fill="#3b9b7e"/><path d="M288 178h36l-5 32h-26z" fill="#e58f65"/></g>
<ellipse cx="120" cy="225" rx="104" ry="15" fill="#2a8a72"/><ellipse cx="120" cy="225" rx="86" ry="10" fill="none" stroke="#bfe6d8" stroke-width="3" stroke-dasharray="7 7"/>
<g class="bowl"><ellipse cx="256" cy="212" rx="22" ry="7" fill="#b9744a"/><path d="M230 212h52l-7 19h-38z" fill="#7fc8ff"/><path d="M246 222q8-7 16 0q-8 7-16 0m16 0l6-4v8z" fill="#fff"/></g>
<g class="bottle"><path d="M195 193h20v-9l-6-12h-8l-6 12z" fill="#2a8a72"/><rect x="191" y="192" width="28" height="35" rx="6" fill="#fff" stroke="#9ccfbe" stroke-width="2"/><path d="M205 199c9 11 6 18 0 18s-9-7 0-18z" fill="#5bb8f5"/></g>
<g class="cat">
<g class="tail" fill="none"><path d="M154 212c42 2 44-32 26-46" stroke="#d99743" stroke-width="14" stroke-linecap="round"/>
<path d="M154 212c42 2 44-32 26-46" stroke="#4a2a14" stroke-width="14" stroke-dasharray="0 14 6 9 6 9 6 9 40"/><path d="M181 167l-1-1" stroke="#4a2a14" stroke-width="14" stroke-linecap="round"/></g>
<ellipse cx="120" cy="192" rx="42" ry="35" fill="#e2a24c"/><ellipse cx="120" cy="203" rx="19" ry="22" fill="#fff3e0"/>
${rosette(89, 186)}${rosette(94, 203)}${rosette(85, 200, 3)}${rosette(151, 186)}${rosette(146, 203)}${rosette(155, 200, 3)}${spot(113, 195)}${spot(127, 197)}${spot(119, 206)}${spot(110, 209)}${spot(130, 210)}
<ellipse cx="101" cy="223" rx="14" ry="8" fill="#fff3e0"/><ellipse cx="139" cy="223" rx="14" ry="8" fill="#fff3e0"/>
<g class="head">
<path d="M80 122l-2-37q0-6 6-3l27 19zM160 122l2-37q0-6-6-3l-27 19z" fill="#e2a24c"/>
<path d="M87 110l-1-16 13 9zM153 110l1-16-13 9z" fill="#ffb5b5"/>
<ellipse cx="120" cy="139" rx="47" ry="38" fill="#e2a24c"/><ellipse cx="120" cy="154" rx="24" ry="17" fill="#fff3e0"/>
<path d="M120 103v14M111 104l1 12M129 104l-1 12M101 107l4 12M139 107l-4 12M80 128l11 3M160 128l-11 3M77 138l9 1M163 138l-9 1M84 163l9-3M156 163l-9-3" stroke="#4a2a14" stroke-width="4" stroke-linecap="round" fill="none"/>
<g class="open"><g fill="#7cc142" stroke="#33261d" stroke-width="2.5"><ellipse cx="101" cy="138" rx="9" ry="10.5"/><ellipse cx="139" cy="138" rx="9" ry="10.5"/></g><ellipse cx="101" cy="138" rx="5.5" ry="8" fill="#33261d"/><ellipse cx="139" cy="138" rx="5.5" ry="8" fill="#33261d"/><g fill="#fff"><circle cx="104" cy="134" r="3.2"/><circle cx="142" cy="134" r="3.2"/><circle cx="99" cy="142" r="1.7"/><circle cx="137" cy="142" r="1.7"/></g></g>
<path class="smiling" d="M92 140q9-12 18 0M130 140q9-12 18 0" fill="none" stroke="#33261d" stroke-width="4.5" stroke-linecap="round"/>
<ellipse cx="87" cy="153" rx="8" ry="5" fill="#ff9d9d" opacity=".75"/><ellipse cx="153" cy="153" rx="8" ry="5" fill="#ff9d9d" opacity=".75"/>
<path class="laugh" d="M110 154h20q-2 13-10 13t-10-13z" fill="#a8433c"/>
<path d="M115 148h10l-5 6z" fill="#e8767a"/><path class="smile" d="M110 156q5 6 10 0q5 6 10 0" fill="none" stroke="#33261d" stroke-width="2.6" stroke-linecap="round"/>
<path d="M78 147l-17-4M78 154l-17 3M162 147l17-4M162 154l17 3" stroke="#8a5a2b" stroke-width="2.2" stroke-linecap="round"/>
</g>
<path d="M91 172q29 16 58 0" fill="none" stroke="#1f6f5c" stroke-width="7" stroke-linecap="round"/><circle cx="120" cy="183" r="6.5" fill="#ffd25e" stroke="#d9a52c" stroke-width="1.5"/>
</g>
<g class="hearts">${heart(48, 128)}${heart(196, 118)}${heart(66, 100)}${heart(178, 90)}</g></svg>`;
