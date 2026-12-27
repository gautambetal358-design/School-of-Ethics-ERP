import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { CalendarCheck, CheckCheck, Save, RefreshCw, CloudOff, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { errorText, todayIso, useApi, classOptions, sectionOptions, firstClass, selectedYear } from "@/erp/api";
import {
  discardQueuedAttendance,
  forceSyncQueuedAttendance,
  listAttendanceQueue,
  queueAttendance,
  readAttendanceCache,
  syncAttendanceQueue,
  writeAttendanceCache,
} from "@/erp/offlineAttendance";
import { Card, Empty, Loading, PageHead, ClassOptions } from "@/erp/ui";

export default function Attendance() {
  const { meta, can, me } = useOutletContext();
  const api = useApi();
  const [pick, setPick] = useState({ date: todayIso(), ...firstClass(meta) });
  const year = selectedYear() || meta.current_year;
  const userId = me?.user_id || "";
  const cacheKey = [userId, year, pick.date, pick.class_name, pick.section].join("|");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loadedOffline, setLoadedOffline] = useState(false);
  const [marks, setMarks] = useState({});
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const loadQueue = useCallback(async () => {
    try {
      setPending(await listAttendanceQueue(userId));
    } catch {
      setPending([]);
    }
  }, [userId]);

  const loadAttendance = useCallback(async () => {
    if (!pick.class_name) return;
    const params = new URLSearchParams({
      date: pick.date,
      class_name: pick.class_name,
      section: pick.section,
    });
    setError("");
    setLoadedOffline(false);
    try {
      const result = await api("get", `/attendance?${params}`, undefined, { params: { year } });
      await writeAttendanceCache(cacheKey, result);
      setData(result);
    } catch (err) {
      try {
        const cached = await readAttendanceCache(cacheKey);
        if (cached?.data) {
          setData(cached.data);
          setLoadedOffline(true);
          return;
        }
      } catch {
        // Show the network error below if this browser cannot access local storage.
      }
      setData(null);
      setError(errorText(err));
    }
  }, [api, cacheKey, pick.class_name, pick.date, pick.section, year]);

  useEffect(() => {
    setData(null);
    loadAttendance();
  }, [loadAttendance]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const syncPending = useCallback(async () => {
    if (!userId || !navigator.onLine) return;
    setSyncing(true);
    try {
      const result = await syncAttendanceQueue(api, userId);
      await loadQueue();
      if (result.synced) {
        toast.success(`${result.synced} offline attendance record(s) synced`);
        await loadAttendance();
      }
      if (result.conflicts) toast.error(`${result.conflicts} attendance record(s) need review before syncing`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSyncing(false);
    }
  }, [api, loadAttendance, loadQueue, userId]);

  useEffect(() => {
    syncPending();
    window.addEventListener("online", syncPending);
    return () => window.removeEventListener("online", syncPending);
  }, [syncPending]);

  const set = (key) => (e) => setPick(key === "class_name"
    ? { ...pick, class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] }
    : { ...pick, [key]: e.target.value });
  const unmarked = data ? data.students.filter((s) => !marks[s.id]).length : 0;
  const allPresent = () => setMarks(Object.fromEntries(data.students.map((s) => [s.id, "P"])));
  const toggle = (id) => setMarks({ ...marks, [id]: marks[id] === "P" ? "A" : "P" });
  const count = (code) => (data ? data.students.filter((s) => marks[s.id] === code).length : 0);

  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.students.map((s) => [s.id, s.status || ""])));
  }, [data]);

  const save = async () => {
    if (!data) return;
    setSaving(true);
    const payload = {
      ...pick,
      records: Object.entries(marks).filter(([, value]) => value).map(([student_id, status]) => ({ student_id, status })),
    };
    try {
      const result = await api("put", "/attendance", payload, { params: { year } });
      toast.success(`Attendance saved for ${result.saved} students`);
      await loadAttendance();
    } catch (err) {
      if (!navigator.onLine || !err?.response) {
        const baseRecords = Object.fromEntries(data.students.map((student) => [student.id, student.status || ""]));
        const localData = {
          ...data,
          saved: true,
          students: data.students.map((student) => ({ ...student, status: marks[student.id] || "" })),
        };
        try {
          await queueAttendance({
            key: cacheKey,
            userId,
            year,
            payload,
            baseRecords,
            createdAt: new Date().toISOString(),
          });
          await writeAttendanceCache(cacheKey, localData);
          setData(localData);
          await loadQueue();
          toast.success("Saved on this device. It will sync when internet returns.");
        } catch (storageError) {
          toast.error(storageError.message || "Could not save attendance offline.");
        }
      } else {
        toast.error(errorText(err));
      }
    } finally {
      setSaving(false);
    }
  };

  const resolveConflict = async (item, action) => {
    try {
      if (action === "overwrite") {
        if (!navigator.onLine) return toast.error("Connect to the internet to sync this record.");
        await forceSyncQueuedAttendance(api, item);
      } else {
        await discardQueuedAttendance(item.key);
      }
      await loadQueue();
      await loadAttendance();
      toast.success(action === "overwrite" ? "Offline attendance synced." : "Offline changes discarded; server attendance kept.");
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div data-testid="erp-attendance">
      <PageHead icon={CalendarCheck} title="Attendance" text="Mark daily attendance class by class">
        {can("staffattendance:read") && <Link className="erp-btn ghost" to="/erp/staff-attendance" data-testid="attendance-staff-link">Staff Attendance</Link>}
        <Link className="erp-btn ghost" to="/erp/attendance/report" data-testid="attendance-report-link">Monthly Report</Link>
      </PageHead>
      <div className="erp-filters">
        <input type="date" max={todayIso()} value={pick.date} onChange={set("date")} data-testid="attendance-date-input" />
        <select value={pick.class_name} onChange={set("class_name")} data-testid="attendance-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select>
        <select value={pick.section} onChange={set("section")} data-testid="attendance-section-select">{sectionOptions(meta, pick.class_name).map((section) => <option key={section}>{section}</option>)}</select>
      </div>

      {pending.length > 0 && (
        <Card title="Offline attendance sync" icon={navigator.onLine ? RefreshCw : CloudOff} testid="attendance-offline-queue">
          <p className="erp-note">
            {pending.length} saved attendance record(s) are waiting on this device.
            {syncing ? " Syncing…" : navigator.onLine ? " Sync will retry automatically." : " They will sync when internet returns."}
          </p>
          {pending.map((item) => (
            <div key={item.key} className="erp-note" data-testid="attendance-pending-item">
              <b>{item.payload.class_name} - {item.payload.section}</b> · {item.payload.date}
              {item.lastError && <p role="alert">Sync needs attention: {typeof item.lastError === "string" ? item.lastError : JSON.stringify(item.lastError)}</p>}
              {item.conflicts?.length > 0 && (
                <div>
                  <p><AlertTriangle size={15} /> Server attendance changed since this device loaded it. Choose which version to keep.</p>
                  <button className="erp-btn" type="button" onClick={() => resolveConflict(item, "overwrite")}>Use my offline attendance</button>{" "}
                  <button className="erp-btn ghost" type="button" onClick={() => resolveConflict(item, "keep-server")}>Keep server attendance</button>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {!pick.class_name ? <Empty>No class is assigned to you yet. Ask the administrator to add your email and class assignments to your staff record.</Empty>
        : !data ? <Loading error={error} />
          : <Card className="flush" title={`${pick.class_name} - ${pick.section}`} testid="attendance-card"
            action={data.students.length > 0 && <button className="erp-btn" onClick={allPresent} data-testid="attendance-all-present"><CheckCheck size={15} /> Mark all present</button>}>
            {data.students.length ? <>
              <p className="erp-note" data-testid="attendance-status-note">
                {loadedOffline ? "Offline copy loaded from this device." : data.saved ? "Attendance is already saved for this day. You can change it and save again." : "Attendance is not marked for this day yet."}
              </p>
              <p className="erp-note erp-attend-tip">Quick way: tap <b>Mark all present</b>, then tap the name of each absent student, and save.</p>
              <ul className="erp-attend">{data.students.map((student) => (
                <li key={student.id} className={marks[student.id] || ""} data-testid={`attendance-row-${student.roll_no}`}>
                  <button type="button" className="who" onClick={() => toggle(student.id)} data-testid={`attendance-toggle-${student.roll_no}`}><b>{student.name}</b><small>Roll No. {student.roll_no || "—"}</small></button>
                  <div>{[["P", "Present"], ["A", "Absent"]].map(([code, label]) => <button key={code} className={`${code} ${marks[student.id] === code ? "active" : ""}`} onClick={() => setMarks({ ...marks, [student.id]: code })} data-testid={`attendance-${code}-${student.roll_no}`}>{label}</button>)}</div>
                </li>
              ))}</ul>
              <div className="erp-formactions pad erp-attend-bar" data-testid="attendance-summary-bar">
                <span><b className="p">{count("P")} present</b> · <b className="a">{count("A")} absent</b>{unmarked ? ` · ${unmarked} not marked` : ""}</span>
                <button className="erp-btn" disabled={saving || unmarked === data.students.length} onClick={save} data-testid="attendance-save-button"><Save size={15} /> {saving ? "Saving…" : navigator.onLine ? "Save Attendance" : "Save Offline"}</button>
              </div>
            </> : <Empty>No active students in this class and section.</Empty>}
          </Card>}
    </div>
  );
}
