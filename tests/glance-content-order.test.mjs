import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import ts from 'typescript';

const read=file=>readFileSync(new URL(`../app/${file}`,import.meta.url),'utf8');
for(const file of ['airport-focus-production.tsx','airport-focus-preview.tsx'])test(`${file}: home does not append a second checkpoint section`,()=>{
 const source=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const homes=[];
 function visit(node){if((ts.isJsxSelfClosingElement(node)||ts.isJsxOpeningElement(node))&&['AirportGlance','AirportGlancePreview'].includes(node.tagName.getText(source)))homes.push(node);ts.forEachChild(node,visit);}
 visit(source);assert.equal(homes.length,1);
 const attrs=homes[0].attributes.properties;
 const prop=name=>attrs.find(p=>ts.isJsxAttribute(p)&&p.name.getText(source)===name)?.initializer?.getText(source);
 assert.ok(prop('overviewExtras').includes('HolidayList'));assert.ok(prop('overviewExtras').includes('focus-staff-links'));
 assert.doesNotMatch(prop('overviewExtras'),/CountryTrends|HomeCheckpoint/);
 assert.equal(prop('trailingContent'),undefined);
});
test('a single checkpoint detail belongs to the top wait panel and shares its summary and scope',()=>{
 const glance=read('airport-glance-preview.tsx'),overview=read('departure-overview.tsx');
 assert.doesNotMatch(glance,/trailingContent/);
 assert.equal((glance.match(/<HomeCheckpointDetails /g)||[]).length,1);
 assert.match(glance,/checkpointDetails=\{checkpointDetails\}/);
 assert.match(glance,/<HomeCheckpointDetails summary=\{summary\} now=\{clock\} lang=\{lang\} scope=\{scope\}/);
 assert.match(overview,/<section className="k-panel k-waits"[^]*?<CheckpointRanking [^]*?\{props.checkpointDetails\}\s*<\/section>/);
 assert.doesNotMatch(read('home-checkpoint-waits.tsx'),/CompactCheckpoints|최단 대기|최장 대기/);
});
