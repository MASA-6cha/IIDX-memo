import assert from 'node:assert/strict';
import test from 'node:test';
import {loadSource} from './load-source.mjs';
const {reconcileSongIdentities,songNames,seriesFromMusicId}=await loadSource('../lib/song-identity.ts');
const {mergeCatalogImport,parseCatalogImport}=await loadSource('../lib/catalog-import.ts');
const {mergeCatalog,migrateLegacyState}=await loadSource('../lib/iidx-catalog.ts');
const {blankNote,initialState}=await loadSource('../lib/iidx-data.ts');
const {makeBackup,parseBackup}=await loadSource('../lib/iidx-backup.ts');
const {initialLibraryView}=await loadSource('../lib/iidx-view.ts');
const at='2026-09-27T00:00:00Z',origin={label:'analysis.json'};
const song=(id,title='ＡＢＣ ～test～',artist='Artist')=>({id,title,artist,series:33,bpm:'180',soflan:false,removed:false});
const chart=(id,extra={})=>({id:`${id}:SP:ANOTHER`,songId:id,mode:'SP',difficulty:'ANOTHER',level:12,unofficialRatings:{},...extra});
const base=(songs=[song('idt-999001')],charts=songs.map(s=>chart(s.id,{community:{sp12:{normal:{value:2,label:'B'},hard:null}}})))=>({schemaVersion:1,source:'iidx-data-table',fetchedAt:at,sourceUpdatedAt:null,seriesNames:{33:'test'},songs,charts});
const input=(music_id=900000001,title='ABC ~test~',artist='Artist')=>parseCatalogImport(JSON.stringify({schema:'iidx-info-exporter/songs/1',songs:[{music_id,title,artist,charts:{SPA:{level:11,note_count:1234,radar:{NOTES:0}}}}]}));
const mapping=(music_id=900000001,publicId='999001')=>parseCatalogImport(JSON.stringify({schema:'iidx-song-identities/1',links:[{music_id,song_key:`iidx-data-table:${publicId}`}]}));

test('Five-digit music IDs repair saved unknown series without changing established provider series',()=>{
 assert.equal(seriesFromMusicId(19071),19);assert.equal(seriesFromMusicId(12058),12);
 assert.equal(seriesFromMusicId(34001),34);assert.equal(seriesFromMusicId(1234),null);
 assert.equal(seriesFromMusicId(900000001),null);
 let catalog=mergeCatalogImport(null,input(34001,'New chart'),origin,at).catalog;
 assert.equal(catalog.songs[0].series,34);assert.equal(catalog.seriesNames[34],'ZINRAI');
 const legacy={...catalog,songs:catalog.songs.map(s=>({...s,series:-2})),seriesNames:{[-2]:'シリーズ不明'}};
 catalog=reconcileSongIdentities(legacy);
 assert.equal(catalog.songs[0].series,34);assert.equal(catalog.seriesNames[34],'ZINRAI');
 const publicSong={...song('idt-1111','New chart'),series:1.5};
 const merged=reconcileSongIdentities({...catalog,songs:[...catalog.songs,publicSong],songIdentities:{links:{34001:'idt-1111'},redirects:{}}});
 assert.equal(merged.songs[0].series,1.5);
});

test('Analysis display wins, public and old analysis names remain aliases across public refreshes',()=>{
 let catalog=mergeCatalogImport(base(),input(),origin,at).catalog;
 assert.equal(catalog.songs.length,1);assert.equal(catalog.songs[0].title,'ABC ~test~');assert.equal(catalog.songs[0].publicId,'idt-999001');
 assert(songNames(catalog.songs[0]).some(s=>s.title==='ＡＢＣ ～test～'));
 catalog=mergeCatalogImport(catalog,input(900000001,'New analysis title','New artist'),origin,'2026-09-28T00:00:00Z').catalog;
 const incoming=base([song('idt-999001','Changed provider title','Provider artist')]);incoming.charts[0].community.sp12.normal.label='A';
 catalog=mergeCatalog(catalog,incoming,initialState()).catalog;
 assert.equal(catalog.songs[0].title,'New analysis title');assert(songNames(catalog.songs[0]).some(s=>s.title==='ABC ~test~'));assert(songNames(catalog.songs[0]).some(s=>s.title==='Changed provider title'));
 assert.equal(catalog.charts[0].community.sp12.normal.label,'A');assert.equal(catalog.charts[0].level,11);assert.equal(catalog.charts[0].radar.values[0],0);
});

test('Imported-first ID stays stable when provider title changes after first linkage',()=>{
 let catalog=mergeCatalogImport(null,input(),origin,at).catalog;
 catalog=mergeCatalog(catalog,base(),initialState()).catalog;
 assert.equal(catalog.songs[0].id,'arcade-900000001');assert.equal(catalog.songs[0].publicId,'idt-999001');
 catalog=mergeCatalog(catalog,base([song('idt-999001','Completely renamed','Changed')]),initialState()).catalog;
 assert.equal(catalog.songs.length,1);assert.equal(catalog.songs[0].id,'arcade-900000001');assert.equal(catalog.songs[0].title,'ABC ~test~');assert.equal(catalog.charts[0].community.sp12.normal.label,'B');
});

test('Explicit mapping joins unrelated spellings; repeated mappings and JSON round trips are idempotent',()=>{
 const imported=mergeCatalogImport(base(),input(900000001,'different name','another artist'),origin,at).catalog;
 assert.equal(imported.songs.length,2);
 const result=mergeCatalogImport(imported,mapping(),{label:'map.json'},at).catalog;
 assert.equal(result.songs.length,1);assert.equal(result.songs[0].title,'different name');assert.equal(result.charts[0].community.sp12.normal.label,'B');
 const again=mergeCatalogImport(JSON.parse(JSON.stringify(result)),mapping(),{label:'map.json'},at).catalog;
 assert.deepEqual(again,result);
});

test('Duplicate identity redirects preserve notes, folders, manual fields and score histories with conflicts intact',()=>{
 const old=mergeCatalogImport(null,input(),origin,at).catalog;
 const duplicate={...old,songs:[...base().songs,...old.songs],charts:[...base().charts,...old.charts]};
 const catalog=reconcileSongIdentities(duplicate),id=catalog.songs[0].id,other=id==='idt-999001'?'arcade-900000001':'idt-999001';
 const state=initialState();const target=`${id}:SP:ANOTHER`,legacy=`${other}:SP:ANOTHER`;
 const n=blankNote();n.left.comment='original';state.notes[legacy+':1P']=n;state.notes[target+':2P']=blankNote();state.notes[legacy+':2P']={...blankNote(),flip:true};
 state.folders[0].songIds=[id,other];state.manualCharts={[legacy]:{noteCount:1234,updatedAt:at}};
 const score=(gameVersion,exScore)=>({gameVersion,exScore,pgreat:null,great:null,missCount:null,lamp:'CLEAR',djLevel:null,fetchedAt:at,importedAt:at});state.playData={imports:{},records:{[legacy]:score(33,2000)},history:{[legacy]:{'33':score(33,2000)},[target]:{'32':score(32,1900)}}};
 const before=JSON.stringify(state),m=migrateLegacyState(state,catalog);
 assert.equal(JSON.stringify(state),before);assert.equal(m.state.notes[target+':1P'].left.comment,'original');assert(m.state.notes[legacy+':2P']);assert.equal(m.conflicts,1);
 assert.deepEqual(m.state.folders[0].songIds,[id]);assert(m.state.manualCharts[target]);assert(m.state.playData.history[target]['32']);assert(m.state.playData.history[target]['33']);assert(!m.state.playData.history[legacy]);
 assert.deepEqual(parseBackup(makeBackup(m.state,initialLibraryView())).data.songIdentities,m.state.songIdentities);
});

test('Ambiguous provider titles, historical variants and different music IDs are not collapsed',()=>{
 const imported=mergeCatalogImport(null,input(),origin,at).catalog;
 const catalog=reconcileSongIdentities({...imported,songs:[song('idt-999001'),song('idt-999002'),...imported.songs],charts:[...base().charts,...imported.charts]});
 assert.equal(catalog.songs.length,3);assert(catalog.identityIssues.length);
 const variant=mergeCatalogImport(base(),input(900000002,'ABC ~test~ (AC 3rd)'),origin,at).catalog;assert.equal(variant.songs.length,2);
 const first=mergeCatalogImport(base(),input(),origin,at).catalog;
 const conflict=mergeCatalogImport(first,input(900000002),origin,at);assert.equal(conflict.acceptedCharts,0);
});

test('Correspondence files reject duplicate and conflicting IDs before any catalog mutation',()=>{
 const value={schema:'iidx-song-identities/1',links:[{music_id:1,song_key:'iidx-data-table:5'},{music_id:2,song_key:'iidx-data-table:5'}]};assert.throws(()=>parseCatalogImport(JSON.stringify(value)),/1対1/);
 const first=mergeCatalogImport(base(),input(),origin,at).catalog,before=JSON.stringify(first);
 assert.throws(()=>mergeCatalogImport(first,mapping(900000001,'999002'),origin,at),/別の曲/);assert.equal(JSON.stringify(first),before);
});

test('Mapping can be imported before analysis and both refreshed catalogs preserve its ID pairing',()=>{
 const mapped=mergeCatalogImport(base(),mapping(),origin,at).catalog;
 const refreshed=mergeCatalog(mapped,base(),initialState()).catalog;
 const imported=mergeCatalogImport(refreshed,input(900000001,'unrelated title','unrelated artist'),origin,at).catalog;
 assert.equal(imported.songs.length,1);assert.equal(imported.songs[0].id,'idt-999001');assert.equal(imported.songs[0].title,'unrelated title');
});

test('Saved provider spellings still match score imports after analysis renames the display title',async()=>{
 const {matchPlayImport}=await loadSource('../lib/play-data.ts');
 let catalog=mergeCatalogImport(base(),input(),origin,at).catalog;
 catalog=mergeCatalogImport(catalog,input(900000001,'Entirely new title','New artist'),origin,at).catalog;
 const result=matchPlayImport({entries:[{mode:'SP',title:'ＡＢＣ ～test～',difficulty:'ANOTHER',level:11,score:{}}],legacy:false,duplicates:0},catalog.songs,catalog.charts);
 assert.equal(result[0].target.id,'idt-999001:SP:ANOTHER');
});

test('Official titles resolve by music_id before a public DB download and survive either import order',async()=>{
 const {matchPlayImport}=await loadSource('../lib/play-data.ts');
 const {reconcileStoredCatalog}=await loadSource('../lib/catalog-import.ts');
 const game=input(13047,'Double&#9825;&#9825;Loving Heart','Tatsh feat. Junko Hirata & Sayaka Minami');
 const provider=base([song('idt-1316','Double ♥♥ Loving Heart','Tatsh feat. Junko Hirata & Sayaka Minami')]);
 const gameOnly=mergeCatalogImport(null,game,origin,at).catalog;
 const legacy=structuredClone(gameOnly);delete legacy.songs[0].nameAliases;delete legacy.songIdentities;
 const importedFirst=mergeCatalog(gameOnly,provider,initialState()).catalog;
 const providerFirst=mergeCatalogImport(provider,game,origin,at).catalog;
 for(const catalog of [gameOnly,reconcileStoredCatalog(legacy),importedFirst,providerFirst]){
  const [s]=catalog.songs;assert.equal(catalog.songs.length,1);
  assert.equal(s.title,game.songs[0].title);
  assert(songNames(s).some(n=>n.title==='Double Loving Heart'));
  const entry={mode:'SP',title:'Double Loving Heart',difficulty:'ANOTHER',level:11,score:{}};
  const [match]=matchPlayImport({entries:[entry],legacy:false,duplicates:0},catalog.songs,catalog.charts);
  assert.equal(match.target?.id,s.id+':SP:ANOTHER');
 }
 assert.equal(importedFirst.songs[0].id,gameOnly.songs[0].id);
 assert.equal(providerFirst.songs[0].id,provider.songs[0].id);
});

test('Saved 月下散刃 and 月下散刄 become one row per chart and keep scores, side settings and favorites',async()=>{
 const {reconcileStoredCatalog}=await loadSource('../lib/catalog-import.ts');
 const old='idt-3424',current='idt-103424';
 const catalog=base([song(old,'月下散刃'),song(current,'月下散刄')],[
  chart(old,{noteCount:null}),chart(current,{noteCount:1501}),
  chart(old,{id:old+':DP:ANOTHER',mode:'DP',noteCount:1588}),
 ]);
 catalog.songIdentities={links:{34020:old},redirects:{[current]:old}};
 const repaired=reconcileStoredCatalog(catalog);
 assert.deepEqual(repaired.songs.map(s=>s.id),[current]);
 assert.deepEqual(songNames(repaired.songs[0]).map(n=>n.title).sort(),['月下散刃','月下散刄'].sort());
 assert.equal(repaired.songIdentities.links[34020],current);
 assert.deepEqual(repaired.charts.map(c=>[c.id,c.noteCount]),[[current+':SP:ANOTHER',1501],[current+':DP:ANOTHER',1588]]);
 const played={gameVersion:34,exScore:2476,djLevel:'AA',lamp:'CLEAR',pgreat:null,great:null,missCount:null,fetchedAt:at,importedAt:at};
 const unplayed={...played,exScore:0,djLevel:null,lamp:'NO PLAY'};
 for(const [playedId,unusedId] of [[old,current],[current,old]]){
  const state=initialState(),legacy=old+':SP:ANOTHER',target=current+':SP:ANOTHER';
  state.songIdentities=catalog.songIdentities;
  for(const [key,comment] of [[legacy+':1P','LEFT'],[target+':2P','RIGHT'],[old+':DP:ANOTHER','DP']]){
   const note=blankNote();note.left.comment=comment;state.notes[key]=note;
  }
  state.folders[0].songIds=[old,current];state.folders[0].chartIds=[legacy,target,old+':DP:ANOTHER'];
  state.playData={imports:{},records:{[playedId+':SP:ANOTHER']:played,[unusedId+':SP:ANOTHER']:unplayed},
   history:{[legacy]:{33:{...played,gameVersion:33,exScore:2410}}}};
  const migrated=migrateLegacyState(state,repaired);
  assert.equal(migrated.conflicts,0);assert.deepEqual(migrated.state.playData.records,{[target]:played});
  assert.deepEqual(migrated.state.playData.history[target],{33:{...played,gameVersion:33,exScore:2410},34:played});
  assert.deepEqual(migrated.state.folders[0].songIds,[current]);
  assert.deepEqual(migrated.state.folders[0].chartIds,[target,current+':DP:ANOTHER']);
  assert.equal(migrated.state.notes[target+':1P'].left.comment,'LEFT');assert.equal(migrated.state.notes[target+':2P'].left.comment,'RIGHT');
  assert.equal(migrated.state.notes[current+':DP:ANOTHER'].left.comment,'DP');
  const reopened=reconcileStoredCatalog(JSON.parse(JSON.stringify(repaired)));
  assert.deepEqual(migrateLegacyState(migrated.state,reopened).state,migrated.state);
 }
});

test('Retired game IDs migrate cached records and either order of game JSON refreshes',async()=>{
 const {reconcileStoredCatalog}=await loadSource('../lib/catalog-import.ts');
 const retired=33132,current=34016,title='9-1';
 const historic=mergeCatalogImport(null,input(current,title),origin,at).catalog;
 const legacy=structuredClone(historic);legacy.songs[0].id='arcade-'+retired;legacy.songs[0].importedInfo.musicId=retired;
 legacy.charts[0].songId=legacy.songs[0].id;legacy.charts[0].id=legacy.charts[0].songId+':SP:ANOTHER';
 legacy.songIdentities={links:{[retired]:historic.songIdentities.links[current]},redirects:{}};
 for(const order of [[retired,current],[current,retired]]){
  let catalog=reconcileStoredCatalog(legacy);
  for(const id of order)catalog=mergeCatalogImport(catalog,input(id,title),origin,at).catalog;
  assert.deepEqual(catalog.songs.map(s=>[s.id,s.importedInfo.musicId]),[['arcade-'+current,current]]);
  assert.deepEqual(catalog.charts.map(c=>c.id),['arcade-'+current+':SP:ANOTHER']);
  assert.equal(catalog.songIdentities.redirects['arcade-'+retired],'arcade-'+current);
  assert.equal(catalog.songIdentities.links[retired],undefined);
 }
});

test('Wiki and supplement alone resolve a reviewed spelling in either import order',()=>{
 const title='月下散刄',artist='Artist';
 const wiki=parseCatalogImport(JSON.stringify({schema_version:1,source:{name:'BEMANIWiki 2nd'},updated_at:at,
  songs:[{title,artist,series:34,availability:'listed',charts:{SP:{A:{exists:true,level:12}}}}]}));
 const supplement=parseCatalogImport(JSON.stringify({schema:'iidx-song-supplement/1',
  songs:[{music_id:null,title:'月下散刃',artist,version:34,song_key:'iidx-data-table:3424',charts:{SPA:{level:12,note_count:1501}}}]}));
 for(const [first,second] of [[wiki,supplement],[supplement,wiki]]){
  const initial=mergeCatalogImport(null,first,origin,at).catalog;
  const result=mergeCatalogImport(initial,second,origin,at);
  assert.deepEqual(result.issues,[]);assert.equal(result.catalog.songs.length,1);
  assert.equal(result.catalog.songs[0].id,initial.songs[0].id);assert.equal(result.catalog.charts.length,1);
  assert.equal(result.catalog.charts[0].noteCount,1501);
  const withGame=mergeCatalogImport(result.catalog,input(34020,title,artist),origin,at);
  assert.equal(withGame.acceptedCharts,1);assert.deepEqual(withGame.issues,[]);
  assert.equal(withGame.catalog.songs.length,1);assert.equal(withGame.catalog.songs[0].id,initial.songs[0].id);
  assert.equal(withGame.catalog.songs[0].importedInfo.musicId,34020);assert.equal(withGame.catalog.charts[0].radar.values[0],0);
 }
});

test('A conflicting game ID on a reviewed provider alias is held apart',()=>{
 const a=song('idt-3424','月下散刃'),b=song('idt-103424','月下散刄');
 const attach=(s,musicId)=>({...s,importedInfo:{musicId,title:s.title,artist:s.artist,importedAt:at,origin}});
 const repaired=reconcileSongIdentities(base([attach(a,900000001),attach(b,34020)]));
 assert.equal(repaired.songs.length,2);assert.equal(repaired.charts.length,2);
 assert(repaired.identityIssues.length);assert.equal(repaired.songIdentities.redirects[a.id],undefined);
});
