import officialTitles from './official-song-titles.json';
import {normalized} from './iidx-data';

// Match keys only: keep the catalog's display titles and stable song IDs unchanged.
export const playTitleKey=(title:string)=>normalized(title).replace(/\s+/g,' ');
export const playTitleFormatKey=(title:string)=>playTitleKey(title)
 .replace(/[“”„]/g,'"').replace(/[‘’]/g,"'").replace(/〜/g,'~')
 .replace(/[‐‑–—−]/g,'-').replace(/\s+/g,'');
export const playTitleLatinKey=(title:string)=>playTitleFormatKey(title)
 .normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu,'$1').normalize('NFC')
 .replace(/æ/g,'ae').replace(/ø/g,'o');

// The same official spelling is valid for both the CSV and score-list imports.
export const officialPlayTitleAliases:Record<string,string[]>=officialTitles;

// Some distinct arcade songs differ only in capitalization on the official site.
// Keep their identities separate even if the other song's chart is absent locally.
const officialCases=new Map<string,Set<string>>();
for(const titles of Object.values(officialTitles)){
 for(const title of titles){
  const key=playTitleKey(title);
  const variants=officialCases.get(key)??new Set<string>();
  variants.add(title.normalize('NFKC'));
  officialCases.set(key,variants);
 }
}
export function caseDistinctOfficialTitle(title:string){
 const variants=officialCases.get(playTitleKey(title));
 const spelling=title.normalize('NFKC').trim();
 return variants&&variants.size>1&&variants.has(spelling)?spelling:null;
}
