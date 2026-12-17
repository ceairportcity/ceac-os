import {test,expect} from '@playwright/test';
const people=[{id:'sender',full_name:'Gabriel Rockson',job_title:'IT Head',managed_units:['it'],member_units:['it']},{id:'pastor',full_name:'Group Pastor',job_title:'Group Pastor',is_group_pastor:true,managed_units:[],member_units:[]},{id:'copied',full_name:'Media Head',job_title:'Media Head',managed_units:['media'],member_units:['media']}];
async function mock(page,{denySend=false,initialStatus="pending_decision",projectAuthority=false}={}){
 const writes=[];let status=initialStatus;let versions=[{id:'version',memo_id:'memo',version_no:1,subject:'Media Team Digital Transformation Initiative',body:'Dear Pastor,\n**Digital transformation proposal**\nPlease review the attached initiative.',sent_at:'2026-10-28T12:00:00Z'}];
 let messages=[{id:'other',room_id:'room',author_id:'copied',body:'Please review the latest proposal.',created_at:'2026-10-28T10:00:00Z',profiles:{full_name:'Media Head'},room_message_refs:[],room_mentions:[]},{id:'own',room_id:'room',author_id:'sender',body:'I will share the supporting documents.',created_at:'2026-10-28T10:01:00Z',profiles:{full_name:'Gabriel Rockson'},room_message_refs:[],room_mentions:[]}];
 const room={id:'room',kind:'unit',unit_id:'it',units:{name:'IT & Systems'},name:'IT & Systems',last_body:'Latest proposal',last_author:'Gabriel',last_at:'2026-10-28T10:01:00Z',unread_count:1};
 const recipients=[{memo_id:'memo',profile_id:'pastor',kind:'to'},{memo_id:'memo',profile_id:'copied',kind:'cc'}];
 const memo=()=>({id:'memo',org_id:'org',sender_id:'sender',status,decision_required:true,decision_scope:'cross_department',unit_id:null,decision_maker_id:'pastor',current_version_id:'version',created_at:'2026-10-28T12:00:00Z',updated_at:'2026-10-28T12:00:00Z',memo_versions:versions,memo_recipients:recipients});
 await page.routeWebSocket('**',socket=>socket.close());
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),name=url.pathname.split('/').pop();
  if(!url.pathname.includes('/rest/v1/')&&!url.pathname.includes('/auth/v1/'))return ['127.0.0.1','localhost'].includes(url.hostname)?route.continue():route.abort();
  const object=(req.headers().accept||'').includes('vnd.pgrst.object');
  const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data),headers:{'content-range':`0-0/${Array.isArray(data)?data.length:1}`}});
  if(req.method()==='POST')writes.push({name,body:req.postDataJSON()});
  if(name==='send_room_message'){
   if(denySend)return reply({message:'Synthetic send denied'},403);
   messages.push({id:'sent',room_id:'room',author_id:'sender',body:req.postDataJSON().p_body,created_at:'2026-10-28T12:03:00Z',profiles:{full_name:'Gabriel Rockson'},room_message_refs:[],room_mentions:[]});return reply('sent');
  }
  if(name==='remove_own_room_message'){messages=messages.filter(m=>m.id!==req.postDataJSON().p_message_id);return reply(null);}
  if(name==='save_memo_draft')return reply({version_id:'draft-version',updated_at:'2026-10-28T12:02:00Z'});
  if(name==='send_memo')return denySend?reply({message:'Synthetic memo send denied'},403):reply(null);
  if(name==='respond_to_memo'){status=req.postDataJSON().p_action;return reply(req.postDataJSON().p_exchange_id);}
  const rows={my_room_directory:[room],rooms:object?room:[room],room_reads:object?null:[],room_messages:messages,unit_memberships:[{profile_id:'sender'},{profile_id:'copied'}],profiles:people,units:[{id:'it',name:'IT & Systems'},{id:'media',name:'Media'}],work_items:[],projects:[],operational_file_links:[],mark_room_read:null,memo_recipient_directory:people,memos:object?memo():[memo()],memo_exchanges:[],mark_memo_read:null,capabilities:projectAuthority?(object?{id:"legacy-project-grant"}:[{id:"legacy-project-grant"}]):(object?null:[])};
  return reply(name in rows?rows[name]:[]);
 });return writes;
}
for(const width of [1440,390,320])test(`Rooms timeline, composer, own removal and back navigation at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:960});const writes=await mock(page);
 await page.goto('/tests/fixtures/messages-workspace.html');
 await page.getByRole('navigation',{name:'Messages sections'}).getByRole('button',{name:'Rooms',exact:true}).click();
 await page.getByRole('button',{name:/IT & Systems/}).click();
 await expect(page.getByText('Please review the latest proposal.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Delete',exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Room details',exact:true}).click();await expect(page.getByRole('complementary',{name:'Room details'})).toBeVisible();
 await page.getByRole('button',{name:'Close Room details',exact:true}).click();
 const input=page.getByRole('textbox',{name:'Room message'});const before=await input.evaluate(el=>el.clientHeight);
 await input.fill('A long message\nwith a second line\nand a third line\nand a fourth line');expect(await input.evaluate(el=>el.clientHeight)).toBeGreaterThan(before);
 await input.fill('Synthetic new message');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.getByText('Synthetic new message',{exact:true})).toBeVisible();
 await page.locator('.room-message').filter({hasText:'I will share the supporting documents.'}).hover();
 page.on('dialog',dialog=>dialog.accept());await page.locator('.room-message').filter({hasText:'I will share the supporting documents.'}).getByRole('button',{name:'Delete',exact:true}).click();
 await expect(page.getByText('I will share the supporting documents.',{exact:true})).toHaveCount(0);
 expect(writes.some(w=>w.name==='remove_own_room_message'&&w.body.p_message_id==='own')).toBeTruthy();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 expect(await page.locator('input[type="file"]').count()).toBeGreaterThan(0);
 await expect(page.getByRole('button',{name:/Speak|microphone/i})).toHaveCount(0);
 await page.screenshot({path:`test-artifacts/messages-rooms-${width}.png`,fullPage:true});
 if(width>790)await page.getByRole("button",{name:"Back from Room"}).focus();
 await page.getByRole('button',{name:'Back from Room'}).click();await expect(page.getByRole('searchbox',{name:'Search Rooms'})).toBeVisible();
});
test('failed Room send retains the draft',async({page})=>{
 await mock(page,{denySend:true});await page.goto('/tests/fixtures/messages-workspace.html');await page.getByRole('navigation',{name:'Messages sections'}).getByRole('button',{name:'Rooms',exact:true}).click();await page.getByRole('button',{name:/IT & Systems/}).click();
 const input=page.getByRole('textbox',{name:'Room message'});await input.fill('Retained message');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(input).toHaveValue('Retained message');await expect(page.getByText('Synthetic send denied')).toBeVisible();
});
for(const actor of ['copied','pastor'])test(`Memo decision controls respect ${actor} authority`,async({page})=>{
 const writes=await mock(page);await page.goto(`/tests/fixtures/messages-workspace.html?actor=${actor}`);await page.getByRole('button',{name:'Memos',exact:true}).click();await page.getByRole('button',{name:/Media Team Digital Transformation Initiative/}).click();
 await expect(page.getByText('Digital transformation proposal',{exact:true})).toBeVisible();
 if(actor==='copied'){await expect(page.getByRole('button',{name:'Approve proposal',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Send reply'})).toBeVisible();}
 else {await page.getByRole("button",{name:"Needs your decision"}).click();await expect(page.getByRole('button',{name:'Approve proposal',exact:true})).toHaveCSS('background-color','rgb(22, 120, 201)');await page.getByRole('button',{name:'Approve proposal',exact:true}).click();await expect(page.locator('.memo-status')).toHaveText('Approved');expect(writes.filter(w=>w.name==='respond_to_memo')).toHaveLength(1);}
});
for(const width of [1440,390,320])test(`Memo composition retains failed send and restricts decision recipient at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:960});const writes=await mock(page,{denySend:true});await page.goto('/tests/fixtures/messages-workspace.html');await page.getByRole('button',{name:'New Memo',exact:true}).click();
 await page.getByLabel('To',{exact:true}).fill('Pastor');await page.getByRole('button',{name:/Group Pastor Group Pastor/}).click();
 await page.getByLabel('Subject',{exact:true}).fill('Digital initiative');await page.getByLabel('Message',{exact:true}).fill('A proposal for review.');
 await page.getByLabel('Decision required',{exact:true}).check();await page.getByLabel('Proposal scope').selectOption('cross_department');await page.getByLabel('Decision-maker').selectOption('pastor');
 await page.screenshot({path:`test-artifacts/messages-memo-compose-${width}.png`,fullPage:true});
 if(width<=390)expect(await page.getByRole('button',{name:'Send Memo',exact:true}).evaluate(el=>el.clientWidth)).toBeLessThan(180);
 await page.getByRole('button',{name:'Send Memo',exact:true}).click();await expect(page.getByText('Synthetic memo send denied')).toBeVisible();await expect(page.getByLabel('Subject',{exact:true})).toHaveValue('Digital initiative');
 const saved=writes.find(w=>w.name==='save_memo_draft');expect(saved.body.p_to).toEqual(['pastor']);expect(saved.body.p_decision_scope).toBe('cross_department');expect(saved.body.p_decision_maker_id).toBe('pastor');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('Memo refresh retains a clarification draft and section changes protect unsaved composition',async({page})=>{
 await mock(page);await page.goto('/tests/fixtures/messages-workspace.html?actor=pastor');
 await page.getByRole('button',{name:'Memos',exact:true}).click();
 await page.getByRole('button',{name:/Media Team Digital Transformation Initiative/}).click();
 const response=page.getByRole('textbox',{name:/Reply in this conversation/});
 await response.fill('Please retain this clarification while refreshing.');
 const refreshed=page.waitForResponse(r=>r.url().includes('/rpc/mark_memo_read'));
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await refreshed;
 await expect(response).toBeFocused();
 await expect(response).toHaveValue('Please retain this clarification while refreshing.');
 await response.fill('');
 await page.getByRole('button',{name:'New Memo',exact:true}).first().click();
 await page.getByRole('textbox',{name:'Subject',exact:true}).fill('Unsaved composition');
 page.on('dialog',dialog=>dialog.dismiss());
 await page.getByRole('button',{name:'Rooms',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Subject',exact:true})).toHaveValue('Unsaved composition');
});

for(const width of [1440,1024,900,320])test(`Memo reader keeps document and authorised actions proportionate at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:960});await mock(page);
 await page.goto('/tests/fixtures/messages-workspace.html?actor=pastor');
 await page.getByRole('button',{name:'Memos',exact:true}).click();
 await page.getByRole('button',{name:/Media Team Digital Transformation Initiative/}).click();
 await expect(page.locator(".memo-thread-details")).toBeHidden();
 await expect(page.getByRole("textbox",{name:"Reply in this conversation"})).toBeVisible();
 await page.getByRole("button",{name:"Needs your decision"}).click();
 await expect(page.getByRole("button",{name:"Approve proposal",exact:true})).toBeVisible();
 const document=await page.locator('.memo-document').boundingBox();
 const details=await page.locator('.memo-thread-details').boundingBox();
 const actions=await page.locator('.memo-response').boundingBox();
 const composer=await page.locator('.memo-reply-composer').boundingBox();
 expect(document).toBeTruthy();expect(details).toBeTruthy();expect(actions).toBeTruthy();expect(composer).toBeTruthy();

 await expect(page.locator('.memo-thread-timeline .memo-thread-entry')).toHaveCount(1);
 await expect(page.getByRole('complementary',{name:'Memo details'})).toBeVisible();
 await expect(page.getByRole('region',{name:'Memo attachments'})).toBeVisible();
 await expect(page.getByText('Attachments (0)',{exact:true})).toBeVisible();
 expect(actions.x).toBeGreaterThanOrEqual(details.x);
 expect(actions.y).toBeGreaterThanOrEqual(details.y);
 expect(actions.x+actions.width).toBeLessThanOrEqual(details.x+details.width+1);
 expect(details.width).toBeLessThanOrEqual(Math.min(470,width));
 expect(details.x).toBeGreaterThanOrEqual(0);
 expect(details.x+details.width).toBeLessThanOrEqual(width);
 await page.getByRole("button",{name:"Close memo details"}).click();
 await expect(page.locator(".memo-thread-details")).toBeHidden();
 const reader=await page.locator(".memo-reader").boundingBox();
 expect(document.width).toBeGreaterThanOrEqual(reader.width-1);
 expect(document.width).toBeGreaterThan(250);
 expect(composer.y).toBeGreaterThanOrEqual(document.y+document.height-1);
 expect(composer.height).toBeLessThan(75);
 if(width<=760){
  await expect(page.getByRole('button',{name:'Back to Memo list'})).toBeVisible();
 }
 await expect(page.locator('.memo-thread-entry-heading strong').first()).toBeVisible();
 await expect(page.locator('.memo-thread-entry-heading time').first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:`test-artifacts/messages-memo-reader-${width}.png`,fullPage:true});
});

for(const allowed of [true,false])test(`Memo project conversion follows existing Projects authority: ${allowed}`,async({page})=>{
 await mock(page,{initialStatus:'approved',projectAuthority:allowed});
 await page.goto('/tests/fixtures/messages-workspace.html?actor=copied');
 await page.getByRole('button',{name:'Memos',exact:true}).click();
 await page.getByRole('button',{name:/Media Team Digital Transformation Initiative/}).click();
 await expect(page.locator('.memo-status')).toHaveText('Approved');
 await page.getByRole("button",{name:"Details",exact:true}).click();
 if(allowed){
  await expect(page.getByLabel('Project title',{exact:true})).toBeVisible();
  const department=page.getByRole('combobox',{name:'Project lead department',exact:true});
  await department.selectOption('it');await expect(department).toHaveValue('it');
 }
 else await expect(page.getByLabel('Project title',{exact:true})).toHaveCount(0);
});

test('Memo missing recipient or text yields visible guidance and never sends',async({page})=>{
 const writes=await mock(page);
 await page.goto('/tests/fixtures/messages-workspace.html');
 await page.getByRole('button',{name:'New Memo',exact:true}).first().click();
 await page.getByRole('button',{name:'Send Memo',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Choose at least one recipient.');
 await expect(page.getByRole('alert')).toContainText('Enter a subject.');
 await expect(page.getByRole('alert')).toContainText('Write your message.');
 expect(writes.some(entry=>entry.name==='send_memo')).toBe(false);
 await page.getByLabel('To',{exact:true}).fill('Pastor');
 await page.getByRole('button',{name:/Group Pastor Group Pastor/}).click();
 await page.getByLabel('Subject',{exact:true}).fill('Recovered media proposal');
 await page.getByLabel('Message',{exact:true}).fill('Please review the evidence.');
 await expect(page.getByRole('alert').filter({hasText:'Choose at least one recipient.'})).toHaveCount(0);
});

for(const source of ["memo","room"])test("Forward one "+source+" message with fresh recipients and no decision",async({page})=>{
 const writes=await mock(page);
 await page.goto('/tests/fixtures/messages-workspace.html');
 if(source==="room"){
   await page.getByRole("button",{name:"Rooms",exact:true}).click();
   await page.getByRole("button",{name:/IT & Systems/}).click();
   await page.locator('.room-message').filter({hasText:"Please review the latest proposal."}).getByRole("button",{name:"Forward"}).click();
 }else{
   await page.getByRole("button",{name:/Media Team Digital Transformation Initiative/}).click();
   await expect(page.locator('.memo-thread-details')).toBeHidden();
   await page.getByRole("button",{name:"Details",exact:true}).click();
   await expect(page.locator('.memo-thread-details')).toBeVisible();
   await page.getByRole("button",{name:"Close memo details"}).click();
   await page.getByRole("button",{name:"Forward",exact:true}).click();
 }
 await expect(page.getByLabel("Subject",{exact:true})).toHaveValue(/^Fwd: /);
 const message=await page.getByRole("textbox",{name:"Message",exact:true}).inputValue();
 expect(message).toContain(source==="room"?"Please review the latest proposal.":"Digital transformation proposal");
 expect(message).not.toContain("I will share the supporting documents.");
 await expect(page.getByLabel("Decision required",{exact:true})).not.toBeChecked();
 await page.getByRole("button",{name:"Send Memo",exact:true}).click();
 await expect(page.getByText("Choose at least one recipient.")).toBeVisible();
 expect(writes.filter(w=>["save_memo_draft","send_memo","respond_to_memo"].includes(w.name))).toHaveLength(0);
 await page.getByLabel("To",{exact:true}).fill("Pastor");
 await page.getByRole("button",{name:/Group Pastor Group Pastor/}).click();
 await page.getByRole("button",{name:"Send Memo",exact:true}).click();
 await expect.poll(()=>writes.filter(w=>w.name==="send_memo").length).toBe(1);
 const saved=writes.find(w=>w.name==="save_memo_draft").body;
 expect(saved.p_id).not.toBe("memo");
 expect(saved.p_to).toEqual(["pastor"]);
 expect(saved.p_cc).toEqual([]);
 expect(saved.p_decision_required).toBe(false);
});
