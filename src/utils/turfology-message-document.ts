import { sanitizeQuotedHtml, htmlToPlainText } from './sanitize.js';
import { REMOTE_IMAGES_BLOCKED_MARKER } from './remote-images-marker';

interface MessageDocument {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string;
  html: string;
  plainText: boolean;
  text: string;
}

// Build a read-only snapshot of the selected email. Never navigate the popup
// to sender-provided URLs or insert raw HTML. Respect the reader's existing
// image permissions without restoring any blocked data-original-src attributes.
export function openMessageDocument(message: MessageDocument, print = false): boolean {
  const popup = window.open('', '_blank', 'popup,width=1000,height=850,resizable=yes,scrollbars=yes');
  if (!popup) return false;
  try {
    popup.opener = null;
    const doc = popup.document;
    const csp = doc.createElement('meta');
    csp.httpEquiv = 'Content-Security-Policy';
    const remoteBlocked = message.html.includes(REMOTE_IMAGES_BLOCKED_MARKER);
    const imageSources = remoteBlocked ? 'data: blob:' : 'data: blob: https: http:';
    csp.content = `default-src 'none'; style-src 'unsafe-inline'; img-src ${imageSources}; font-src 'self' data:; base-uri 'none'; form-action 'none'`;
    doc.head.appendChild(csp);
    doc.title = message.subject;
    const style = doc.createElement('style');
    style.textContent = 'html{background:white;color:#111;font:15px/1.5 Arial,sans-serif}body{margin:24px auto;max-width:950px;padding:0 24px}h1{font-size:22px;overflow-wrap:anywhere}header{border-bottom:1px solid #ccc;padding-bottom:16px;margin-bottom:24px}header p{margin:4px 0;overflow-wrap:anywhere}article{overflow-wrap:anywhere}img,table{max-width:100%}pre{white-space:pre-wrap}button{padding:8px 16px;cursor:pointer;margin-right:8px}@font-face{font-family:"Turfology Ad Lib";src:url("/fonts/turf-wordmark.woff2") format("woff2");font-weight:400;font-display:swap} @page{margin:0.8in 0.5in 0.65in;@top-center{content:"Turfology";font-family:"Turfology Ad Lib",sans-serif;font-size:24pt;font-weight:400;color:#000}@bottom-left{content:"Turfology";font-family:"Turfology Ad Lib",sans-serif;font-size:12pt;color:#000}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:10pt Arial,sans-serif;color:#000}} @media print{nav{display:none}html,body{margin:0!important;padding:0!important;max-width:none!important}header{margin-bottom:12px;break-after:auto}article,article table,article tbody,article tr,article td,article div{break-inside:auto!important;page-break-inside:auto!important;break-before:auto!important;break-after:auto!important}article img{max-width:100%!important;max-height:6.4in!important;height:auto!important;object-fit:contain;break-inside:avoid}article{print-color-adjust:exact;-webkit-print-color-adjust:exact}}';
    doc.head.appendChild(style);
    const nav = doc.createElement('nav');
    for (const [label, action] of [['Print', () => popup.print()], ['Close', () => popup.close()]] as const) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', action);
      nav.appendChild(button);
    }
    doc.body.appendChild(nav);
    const header = doc.createElement('header');
    const subject = doc.createElement('h1');
    subject.textContent = message.subject;
    header.appendChild(subject);
    for (const [label, value] of [['From',message.from],['To',message.to],['Cc',message.cc],['Date',message.date]]) {
      if (!value) continue;
      const row = doc.createElement('p');
      const bold = doc.createElement('strong');
      bold.textContent = label + ': ';
      row.append(bold, doc.createTextNode(value));
      header.appendChild(row);
    }
    doc.body.appendChild(header);
    const article = doc.createElement('article');
    if (message.plainText) {
      const pre = doc.createElement('pre');
      pre.textContent = message.text || htmlToPlainText(message.html);
      article.appendChild(pre);
    } else {
      // The compose sanitizer also removes active content and unsafe CSS.
      article.innerHTML = sanitizeQuotedHtml(message.html, { blockRemoteImages: remoteBlocked, blockTrackingPixels: false });
      // A read-only snapshot must not provide navigation or forms.
      article.querySelectorAll('a').forEach((a) => a.removeAttribute('href'));
      article.querySelectorAll('form,iframe,object,embed,script,link,meta,base').forEach((el) => el.remove());
    }
    doc.body.appendChild(article);
    popup.focus();
    const fontReady = doc.fonts.load('24pt "Turfology Ad Lib"').catch(() => []);
    if (print) {
      const images = Array.from(article.querySelectorAll('img'));
      const ready = Promise.all(images.map((img) => img.complete ? Promise.resolve() : new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), {once:true});
        img.addEventListener('error', () => resolve(), {once:true});
      })));
      Promise.race([Promise.all([ready, fontReady]), new Promise<void>((resolve) => setTimeout(resolve, 10000))]).then(() => {
        if (!popup.closed) popup.print();
      });
    }
    return true;
  } catch {
    popup.close();
    return false;
  }
}
