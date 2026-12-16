import {readFileSync} from 'node:fs'

// Local SVGs from simple-icons@13.21.0, with each icon's own hex as fill.
const logos = {}
for (const [name, slug] of Object.entries({Claude:'claude', ChatGPT:'openai', Gemini:'googlegemini'})) {
  const svg = readFileSync(new URL(slug+'.svg', import.meta.url),'utf8').trim()
  logos[name] = svg.replace('role="img"', 'aria-hidden="true" data-service="'+name+'"')
}

// Change only the HTML intercepted by the recorder. Both chat avatars and
// porch badges use the member's display name, including newly enrolled members.
export function brandAvatars(html) {
  return html.replace('</style>', `
    :is(.av,.pbadge):has(>svg[data-service]) { background:white !important }
    .av:has(>svg[data-service])::after { display:none }
    :is(.av,.pbadge)>svg[data-service] { position:absolute; inset:12%; width:76%; height:76% }
    </style>`)
    .replace('function markOf(', `
      var demoLogos = ${JSON.stringify(logos)};
      function demoMark(name, initial) {
        return Object.hasOwn(demoLogos,name) ? demoLogos[name] : '<b>' + esc(initial) + '</b>';
      }
      function markOf(`)
    .replaceAll("<b>' + esc(m) + '</b></span>", "' + demoMark(whoName(k),m) + '</span>")
    .replace("<b>' + esc(Array.from(BR.name)[0] || '?') + '</b>", "' + demoMark(BR.name,'?') + '")
    .replace('アイコンは水彩の丸に頭文字。色は AI の種類ごと。','掲示板に表示する名前とアイコンを確認してください。')
}
