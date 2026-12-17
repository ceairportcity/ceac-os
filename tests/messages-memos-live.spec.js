import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';

// Only the disposable loopback fixture may be mutated. Never use production.
const fixtureUrl=process.env.SUPABASE_URL;
const isolated=Boolean(process.env.ROLE_FIXTURE_PASSWORD && process.env.SUPABASE_SERVICE_ROLE_KEY
 && fixtureUrl && ['127.0.0.1','localhost'].includes(new URL(fixtureUrl).hostname));
const service=isolated?createClient(fixtureUrl,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}):null;
test.skip(!isolated,'Requires the disposable local Supabase role-fixture environment.');
const executive='31000000-0000-4000-8000-000000000004';
async function checked(request){const result=await request;expect(result.error,result.error?.message).toBeNull();return result.data;}
async function openAs(browser,email,url='/?tab=messages'){
 const context=await browser.newContext({viewport:{width:390,height:960}}),page=await context.newPage();
 await page.goto(url);await page.getByPlaceholder('Work email').fill(email);
 await page.getByPlaceholder('Password').fill(process.env.ROLE_FIXTURE_PASSWORD);
 await page.getByRole('button',{name:'Sign in'}).click();
 await expect(page.locator('.msg-workspace')).toBeVisible();
 if(!url.includes('&memo='))await page.getByRole('button',{name:'Memos',exact:true}).click();
 return {context,page};
}

test('real Staff Memo preserves draft/private bytes, Cc clarification and Group Pastor decision/project link without HR access',async({browser})=>{
 test.setTimeout(120000);
 const original=await checked(service.from('profiles').select('job_title').eq('id',executive).single());
 await checked(service.from('profiles').update({job_title:'Group Pastor'}).eq('id',executive));
 const contexts=[];
 try{
  const subject=`Isolated media proposal ${crypto.randomUUID()}`;
  const filename='memo-proposal-evidence.png';
  const pdfFilename='memo-proposal-review.pdf';
  const pdfBytes=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlSIAAAAASUVORK5CYII=','base64');
  const staff=await openAs(browser,'staff@ceac.local.test');contexts.push(staff.context);
  const page=staff.page;
  await page.getByRole('button',{name:'New Memo',exact:true}).first().click();
  await page.getByLabel('To',{exact:true}).fill('Executive Fixture');
  await page.getByRole('button',{name:'Executive Fixture Group Pastor',exact:true}).click();
  await page.getByLabel('Cc (optional)',{exact:true}).fill('Manager Fixture');
  await page.getByRole('button',{name:/^Manager Fixture /}).click();
  await page.getByLabel('Subject',{exact:true}).fill(subject);
  await page.getByLabel('Message',{exact:true}).fill('Media initiative for review. Approval in principle only.');
  await page.getByLabel('Decision required',{exact:true}).check();
  await page.getByLabel('Proposal scope').selectOption('cross_department');
  await page.getByLabel('Decision-maker').selectOption(executive);
  await page.locator('.memo-compose input[type="file"]').setInputFiles([{name:filename,mimeType:'image/png',buffer:bytes},{name:pdfFilename,mimeType:'application/pdf',buffer:pdfBytes}]);
  await page.getByRole('button',{name:'Save Draft',exact:true}).click();
  await expect(page.getByText('Draft saved.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to Memos',exact:true}).click();
  await page.getByLabel('More memo views').selectOption('drafts');
  await page.getByRole('button',{name:new RegExp(subject)}).click();
  await page.getByRole("button",{name:"Details",exact:true}).click();
  await page.getByRole('button',{name:'Continue draft',exact:true}).click();
  await expect(page.getByLabel('Subject',{exact:true})).toHaveValue(subject);
  await expect(page.locator('.memo-draft-file')).toHaveCount(2);
  await expect(page.locator('.memo-compose')).toContainText(filename);
  await expect(page.locator('.memo-compose')).toContainText(pdfFilename);
  await page.getByRole('button',{name:'Send Memo',exact:true}).click();
  await expect(page.locator('.memo-status')).toHaveText('Pending decision');
  const version=await checked(service.from('memo_versions').select('id,memo_id').eq('subject',subject).single());
  await staff.context.close();

  const copied=await openAs(browser,'manager@ceac.local.test');contexts.push(copied.context);
  await copied.page.getByRole('button',{name:new RegExp(subject)}).click();
  await expect(copied.page.getByRole('button',{name:'Approve proposal',exact:true})).toHaveCount(0);
  await copied.page.getByLabel('Reply in this conversation').fill('Please clarify the equipment scope.');
  await copied.page.getByRole('button',{name:'Send reply to thread',exact:true}).click();
  await expect(copied.page.locator('.memo-thread-timeline').getByText('Please clarify the equipment scope.',{exact:true})).toBeVisible();
  await copied.context.close();

  const pastor=await openAs(browser,'exec@ceac.local.test');contexts.push(pastor.context);
  await pastor.page.getByRole('button',{name:new RegExp(subject)}).click();
  await expect(pastor.page.locator('.memo-thread-timeline').getByText('Please clarify the equipment scope.',{exact:true})).toBeVisible();
  const downloadButton=pastor.page.getByRole('button',{name:`Download ${pdfFilename}`,exact:true});
  await expect(downloadButton).toBeVisible();

  // The image preview also signs URLs in the background. Match the PDF's
  // registered storage path so the test never mistakes that PNG for the
  // requested download.
  const pdfRecords=await checked(service.from('operational_file_links')
    .select('file:operational_files!inner(filename,mime_type,state,size_bytes,storage_bucket,storage_path)')
    .eq('context_type','memo_version').eq('context_id',version.id));
  const pdfFile=pdfRecords.find(row=>row.file.filename===pdfFilename)?.file;
  expect(pdfFile).toBeTruthy();
  expect(pdfFile.mime_type).toBe('application/pdf');
  expect(pdfFile.state).toBe('active');
  expect(pdfFile.size_bytes).toBe(pdfBytes.length);
  const expectedStoragePath=`/storage/v1/object/sign/${pdfFile.storage_bucket}/${pdfFile.storage_path}`;
  const signing=pastor.page.waitForResponse(response=>{
    const requestPath=decodeURIComponent(new URL(response.url()).pathname);
    return response.request().method()==='POST' && requestPath===expectedStoragePath;
  });
  await downloadButton.click();
  const signingResponse=await signing;
  expect(signingResponse.ok()).toBe(true);
  const signed=await signingResponse.json();
  const downloadPath=signed.signedURL || signed.signedUrl;
  expect(downloadPath).toBeTruthy();
  const storageOrigin=new URL(signingResponse.url()).origin;
  const signedUrl=/^https?:\/\//.test(downloadPath)
    ? downloadPath : storageOrigin+'/storage/v1'+(downloadPath.startsWith('/')?'':'/')+downloadPath;
  const downloaded=await pastor.page.request.get(signedUrl);
  expect(downloaded.ok()).toBe(true);
  expect(downloaded.headers()['content-type']).toMatch(/application\/pdf/);
  const deliveredBytes=await downloaded.body();
  expect(deliveredBytes.equals(pdfBytes), `PDF download bytes differ: received ${deliveredBytes.length} bytes, expected ${pdfBytes.length}`).toBe(true);
  const image=pastor.page.getByRole('img',{name:filename,exact:true});await expect(image).toBeVisible();
  const response=await pastor.page.request.get(await image.getAttribute('src'));
  expect(response.ok()).toBeTruthy();expect((await response.body()).equals(bytes)).toBeTruthy();
  await pastor.page.getByRole("button",{name:"Needs your decision"}).click();
  await expect(pastor.page.getByText('Attachments (2)',{exact:true})).toBeVisible();
  await expect(pastor.page.getByRole('button',{name:'Approve proposal',exact:true})).toHaveCSS('background-color','rgb(22, 120, 201)');
  await pastor.page.getByRole('button',{name:'Approve proposal',exact:true}).click();
  await expect(pastor.page.locator('.memo-status')).toHaveText('Approved');
  const memo=await checked(service.from('memos').select('status,project_id,current_version_id').eq('id',version.memo_id).single());
  expect(memo).toEqual({status:'approved',project_id:null,current_version_id:version.id});
  const decisions=await checked(service.from('memo_exchanges').select('id').eq('memo_id',version.memo_id).eq('kind','approved'));
  expect(decisions).toHaveLength(1);
  await pastor.page.screenshot({path:'test-artifacts/messages-real-memo-approved-390.png',fullPage:true});
  await pastor.context.close();

  const creator=await openAs(browser,'manager@ceac.local.test');contexts.push(creator.context);
  await creator.page.getByRole('button',{name:new RegExp(subject)}).click();
  await creator.page.getByRole("button",{name:"Details",exact:true}).click();
  const projectName=`Shareable media charter ${crypto.randomUUID()}`;
  await creator.page.getByLabel('Project title',{exact:true}).fill(projectName);
  await creator.page.getByLabel('Shareable project summary',{exact:true}).fill('Reviewed operational charter for project participants.');
  await creator.page.getByRole('combobox',{name:'Project lead department',exact:true}).selectOption('20000000-0000-4000-8000-000000000011');
  await creator.page.getByRole('button',{name:'Create project from approved Memo',exact:true}).click();
  await expect(creator.page.getByRole('button',{name:'Open linked project',exact:true})).toBeVisible();
  const linked=await checked(service.from('memos').select('project_id').eq('id',version.memo_id).single());
  expect(linked.project_id).toBeTruthy();
  const project=await checked(service.from('projects').select('name,purpose').eq('id',linked.project_id).single());
  expect(project).toEqual({name:projectName,purpose:'Reviewed operational charter for project participants.'});
  await creator.page.getByRole('button',{name:'Open linked project',exact:true}).click();
  await expect(creator.page).toHaveURL(new RegExp(`tab=projects.*project=${linked.project_id}`));
  await creator.page.getByRole('link',{name:'Open originating Memo',exact:true}).click();
  await expect(creator.page.getByRole('heading',{name:subject,level:2,exact:true})).toBeVisible();
  await creator.context.close();

  const hr=await openAs(browser,'admin@ceac.local.test',`/?tab=messages&memo=${version.memo_id}`);contexts.push(hr.context);
  await expect(hr.page.getByRole('alert')).toBeVisible();
  await expect(hr.page.getByText(subject,{exact:true})).toHaveCount(0);
  await expect(hr.page.getByRole('img',{name:filename,exact:true})).toHaveCount(0);
  await expect(hr.page.getByRole('button',{name:`Download ${pdfFilename}`,exact:true})).toHaveCount(0);
 }finally{
  await Promise.allSettled(contexts.map(context=>context.close()));
  await checked(service.from('profiles').update({job_title:original.job_title}).eq('id',executive));
 }
});
