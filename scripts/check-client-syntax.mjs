import { readFile, writeFile, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const match = html.match(/<script\s+type=["']module["']\s*>([\s\S]*?)<\/script>/i);
if (!match) throw new Error("Could not find the main module script in index.html");

if (html.includes("#invitePanel,#employeeManagePanel{display:block!important}")) {
  throw new Error("Admin-only panels must not override the hidden class.");
}
if (!html.includes('classList.toggle("hidden", identity.role !== "admin")')) {
  throw new Error("Admin-only panels must be hidden for non-admin users.");
}

// Guard the interactive calendar's bilingual UI and Vietnam-local date context.
const viStart = html.indexOf("  vi: {");
const viEnd = html.indexOf("\n  }\n};", viStart);
if (viStart < 0 || viEnd < 0) throw new Error("Could not locate the Vietnamese translation dictionary.");
const viTranslations = html.slice(viStart, viEnd);
for (const key of ["calendarTitle", "calendarPrev", "calendarNext", "calendarToday", "calendarSelected", "calendarNoData", "calendarWeekdays"]) {
  if (!new RegExp("\\b" + key + "\\s*:").test(viTranslations)) {
    throw new Error("Missing Vietnamese calendar translation: " + key);
  }
}
for (const phrase of ["所选日期的工单数据", "所选日期已提交的修色、清洗和修织工单"]) {
  if (!html.includes(phrase)) throw new Error("Calendar status text does not describe selected-date data: " + phrase);
}
if (!html.includes('let dashboardCalendarMonth=new Date(localWorkDate()+"T12:00:00");')) {
  throw new Error("Calendar initial month must use the Asia/Ho_Chi_Minh work date.");
}
if (!html.includes('btn.setAttribute("aria-label",key+(lang==="zh"')) {
  throw new Error("Calendar day buttons must expose accessible date and quantity labels.");
}
if (!html.includes('#appView .module-page input[type="checkbox"]')) {
  throw new Error("Checkbox controls must keep their dedicated compact sizing rule.");
}

// Attendance is a separate admin-only ledger and must never be treated as payroll.
for (const required of [
  'id="attendanceDate"', 'id="attendanceList"', 'id="saveAttendanceBtn"',
  'attendanceRecords', 'value:"present"', 'value:"leave"', 'value:"absent"', 'value:"holiday"',
  'createdBy:auth.currentUser.uid', 'updatedBy:auth.currentUser.uid'
]) {
  if (!html.includes(required)) throw new Error("Missing attendance workflow safeguard: " + required);
}
if (!html.includes('if(currentRole!=="admin")return;') || !html.includes('if(currentRole!=="admin"||!auth.currentUser)return;')) {
  throw new Error("Attendance read and write handlers must be admin-only.");
}
if (!html.includes('where("workDate","==",date)')) {
  throw new Error("Attendance records must be loaded for one selected date.");
}
if (!html.includes("attendanceStatuses.some(item=>item.value===status)")) {
  throw new Error("Attendance status must be selected from the allowed status list.");
}

if (!html.includes("const batch=writeBatch(db);") || !html.includes("await batch.commit();")) {
  throw new Error("Daily attendance records must be saved in one atomic Firestore batch.");
}
if (!html.includes("if(prepared.length>15){attendanceMessage(") || !html.includes("Mỗi lần chỉ lưu tối đa 15 nhân viên")) {
  throw new Error("Attendance batch size must stay within Firestore security-rule access limits and explain the limit.");
}

if (!html.includes("function isValidAttendanceDate(value)") || !html.includes("function isValidAttendanceMonth(value)") || !html.includes("!isValidAttendanceDate(date)") || !html.includes("!isValidAttendanceMonth(month)")) {
  throw new Error("Attendance dates and monthly reports must reject impossible calendar values.");
}

// Employee attendance comparison headers and range status must follow the selected UI language.
if (!html.includes('const labels=lang==="vi"?["Nhân viên","Sửa màu","Giặt","Sửa dệt","Ngày có phiếu","Có mặt","Nghỉ phép","Vắng mặt","Ngày nghỉ"]')) {
  throw new Error("Employee attendance comparison must provide Vietnamese column headers.");
}
if (!html.includes('"Phạm vi thống kê: "+start+" đến "+end')) {
  throw new Error("Employee attendance comparison must provide Vietnamese range guidance.");
}

// Employee production summary must page through the selected month instead of silently truncating results.
const productionSummaryStart = html.indexOf("async function loadEmployeeProductionSummary()");
const productionSummaryEnd = html.indexOf("function applyEffectiveWage()", productionSummaryStart);
if (productionSummaryStart < 0 || productionSummaryEnd < 0) {
  throw new Error("Could not locate the employee production summary query.");
}
const productionSummaryQuery = html.slice(productionSummaryStart, productionSummaryEnd);
for (const required of ['where("workDate",">=",range.start)', 'where("workDate","<=",range.end)', 'orderBy("workDate")', 'startAfter(page.docs[page.docs.length-1])', 'limit(500)']) {
  if (!productionSummaryQuery.includes(required)) {
    throw new Error("Employee production summary must use cursor pagination: " + required);
  }
}
if (productionSummaryQuery.includes("limit(1000)")) {
  throw new Error("Employee production summary must not silently stop at 1,000 records.");
}
if (!productionSummaryQuery.includes("Promise.allSettled")) {
  throw new Error("Employee production departments must load independently.");
}

// Cross-platform viewport and install-layout safeguards.
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
if (!html.includes('name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"')) {
  throw new Error("Viewport must support iOS safe areas and user zoom.");
}
if (html.includes("maximum-scale=1") || html.includes("user-scalable=no")) {
  throw new Error("Users must be able to zoom the interface for accessibility.");
}
for (const meta of ["apple-mobile-web-app-capable", "apple-mobile-web-app-title", "apple-mobile-web-app-status-bar-style"]) {
  if (!html.includes('name="' + meta + '"')) throw new Error("Missing iOS web app metadata: " + meta);
}
if (Object.hasOwn(manifest, "orientation")) {
  throw new Error("PWA manifest must not lock phones or foldables to portrait orientation.");
}
for (const rule of ["safe-area-inset-top", "safe-area-inset-bottom", "max-width:360px", "max-width:960px", "orientation:landscape"]) {
  if (!html.includes(rule)) throw new Error("Missing cross-device responsive rule: " + rule);
}

const tempUrl = new URL("../.index-syntax-check.mjs", import.meta.url);
const tempPath = fileURLToPath(tempUrl);
try {
  await writeFile(tempPath, match[1], "utf8");
  const result = spawnSync(process.execPath, ["--check", tempPath], { stdio: "inherit" });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else console.log("index.html module JavaScript syntax is valid.");
} finally {
  await unlink(tempPath).catch(() => {});
}
