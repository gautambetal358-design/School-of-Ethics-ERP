import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Camera, IdCard as IdIcon, Printer, History } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { BlobImg } from "@/erp/AppCommon";
import { CardFace } from "@/erp/Extras";
import { Card, Empty, Loading, LOGO, PageHead, Photo, ClassOptions } from "@/erp/ui";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

const StaffCard = ({ p, orientation }) => (
  <section className={`erp-idcard ${orientation}`} data-testid="staff-id-card-paper">
    <header><img src={LOGO} alt="School of Ethics" /><span>Kapasi Road, Kangaon, Hinganghat</span></header>
    <BlobImg path={p.has_photo ? `/staff/${p.id}/photo` : ""} name={p.name} className="idc" />
    <h2>{p.name}</h2><p>{p.designation || "Staff"}{p.department && ` · ${p.department}`}</p>
    <dl><dt>Employee ID</dt><dd>{p.employee_no}</dd><dt>Card No.</dt><dd>{p.card_no || "—"}</dd><dt>Blood Group</dt><dd>{p.blood_group || "—"}</dd><dt>Date of Birth</dt><dd>{p.dob ? shortDate(p.dob) : "—"}</dd><dt>Contact</dt><dd>{p.mobile || "—"}</dd><dt>Address</dt><dd>{p.address || "—"}</dd></dl>
    <footer>STAFF IDENTITY CARD · www.schoolofethics.in</footer>
  </section>
);

// Phone photos are large: shrink to a 900px JPEG before upload (the server accepts up to 2 MB).
const shrink = (file) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(img.src);
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("photo"))), "image/jpeg", 0.85);
  };
  img.onerror = () => reject(new Error("photo"));
  img.src = URL.createObjectURL(file);
});

function PhotoButton({ person, type, onDone }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const take = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      if (type === "student") body.append("kind", "photo");
      body.append("file", await shrink(file), "photo.jpg");
      await api("post", type === "student" ? `/students/${person.id}/files` : `/staff/${person.id}/photo`, body);
      toast.success(`Photo saved for ${person.name}`); onDone();
    } catch (err) { toast.error(err.message === "photo" ? "This picture could not be read. Try again." : errorText(err)); } finally { setBusy(false); }
  };
  return <label className="erp-btn ghost sm" style={{ position: "relative", overflow: "hidden" }}><Camera size={14} /> {busy ? "Saving…" : person.has_photo || person.photo_file_id ? "Retake Photo" : "Take Photo"}
    <input type="file" accept="image/*" capture={type === "student" ? "environment" : "user"} disabled={busy} onChange={take} style={{ position: "absolute", inset: 0, opacity: 0 }} data-testid={`id-card-photo-${person.admission_no || person.employee_no}`} /></label>;
}

function CardList({ type }) {
  const { meta, can } = useOutletContext();
  const api = useApi();
  const [pick, setPick] = useState({ class_name: type === "student" ? "Class 1" : "", section: "" });
  const { data, error, reload } = useLoad(`/id-cards?${new URLSearchParams({ person_type: type, ...pick })}`);
  const [chosen, setChosen] = useState([]);
  const [orientation, setOrientation] = useState("landscape");
  const [printing, setPrinting] = useState(null);
  if (!data) return <Loading error={error} />;
  const people = data.people;
  const toggle = (id) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const generate = async (ids) => {
    try {
      const { issued } = await api("post", "/id-cards/issue", { person_type: type, ids });
      const numbers = Object.fromEntries(issued.map((i) => [i.person_id, i.card_no]));
      setPrinting(people.filter((p) => ids.includes(p.id)).map((p) => ({ ...p, card_no: numbers[p.id] })));
      toast.success(`${issued.length} ID card${issued.length === 1 ? "" : "s"} recorded as issued`);
      setChosen([]); reload();
      setTimeout(() => window.print(), 900);
    } catch (err) { toast.error(errorText(err)); }
  };
  if (printing) return (
    <div data-testid="id-cards-print">
      <div className="erp-inline no-print" style={{ marginBottom: 16 }}><button className="erp-btn ghost" onClick={() => setPrinting(null)} data-testid="id-cards-back">← Back to list</button><button className="erp-btn" onClick={() => window.print()} data-testid="print-button"><Printer size={16} /> Print {printing.length} ID Card{printing.length === 1 ? "" : "s"}</button></div>
      <div
        className={`erp-cardsheet ${orientation}`}
        data-testid="id-cards-sheet"
      >
        {printing.map((p) =>
          type === "student" ? (
            <div key={p.id} className="idc-wrap">
              <CardFace s={p} orientation={orientation} />
              <small>Card No. {p.card_no}</small>
            </div>
          ) : (
            <StaffCard
              key={p.id}
              p={p}
              orientation={orientation}
            />
          )
        )}
      </div>
    </div>
  );
  const issue = can("student:write");
  return (
    <>
    <select
  value={orientation}
  onChange={(e) => setOrientation(e.target.value)}
  aria-label="ID card orientation"
  data-testid="id-card-orientation"
>
  <option value="landscape">Landscape</option>
  <option value="portrait">Portrait</option>
</select>
      <div className="erp-filters">
        {type === "student" && <><select value={pick.class_name} onChange={(e) => { setPick({ ...pick, class_name: e.target.value }); setChosen([]); }} data-testid="pick-class-select"><option value="">All Classes</option><ClassOptions meta={meta} /></select>
          <select value={pick.section} onChange={(e) => { setPick({ ...pick, section: e.target.value }); setChosen([]); }} data-testid="pick-section-select"><option value="">All Sections</option>{meta.sections.map((c) => <option key={c}>{c}</option>)}</select></>}
        {issue && <button className="erp-btn" disabled={!chosen.length} onClick={() => generate(chosen)} data-testid="id-cards-bulk-button"><Printer size={16} /> Generate Selected ({chosen.length})</button>}
      </div>
      <Card className="flush" title={`${people.length} ${type === "student" ? "students" : "teachers & staff"}`} icon={IdIcon} testid="id-cards-list">
        {people.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="id-cards-table"><thead><tr>
          <th>{issue && <input type="checkbox" checked={chosen.length === people.length} onChange={(e) => setChosen(e.target.checked ? people.map((p) => p.id) : [])} data-testid="id-cards-select-all" aria-label="Select all" />}</th>
          <th>{type === "student" ? "Student" : "Name"}</th><th>{type === "student" ? "Class & Roll No." : "Designation"}</th><th>Last Card No.</th><th>Issued On (date &amp; time)</th><th>Times Issued</th><th>Action</th></tr></thead>
          <tbody>{people.map((p) => <tr key={p.id} data-testid={`id-card-row-${p.admission_no || p.employee_no}`}>
            <td>{issue && <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} data-testid={`id-card-check-${p.admission_no || p.employee_no}`} />}</td>
            <td><div className="erp-person">{type === "student" ? <Photo fileId={p.photo_file_id} name={p.name} size={38} lazy /> : <BlobImg path={p.has_photo ? `/staff/${p.id}/photo?v=${p.photo_version}` : ""} name={p.name} />}<span><b>{p.name}</b><small>{p.admission_no || p.employee_no}</small></span></div></td>
            <td>{type === "student" ? `${p.class_name} - ${p.section} · ${p.roll_no || "—"}` : p.designation || "—"}</td><td>{p.card_no || "Not issued"}</td><td>{when(p.issued_at)}</td><td>{p.times_issued}</td>
            <td>{issue && <button className="erp-btn ghost sm" onClick={() => generate([p.id])} data-testid={`id-card-generate-${p.admission_no || p.employee_no}`}><IdIcon size={14} /> Generate</button>}{can(type === "student" ? "file:write" : "staffmember:write") && <> <PhotoButton person={p} type={type} onDone={reload} /></>}</td></tr>)}</tbody></table></div> : <Empty>Nobody found for this filter.</Empty>}
      </Card>
      <Card className="flush" title="ID Card Issue Record" icon={History} testid="id-cards-record">
        {data.issues.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="id-cards-record-table"><thead><tr><th>Card No.</th><th>Name</th><th>{type === "student" ? "Admission No." : "Employee ID"}</th><th>Issued On</th><th>Time</th><th>Issued By</th></tr></thead>
          <tbody>{data.issues.map((i) => <tr key={i.id}><td><b>{i.card_no}</b></td><td>{i.name}</td><td>{i.ref}</td><td>{shortDate(i.issued_at)}</td><td>{new Date(i.issued_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</td><td>{i.issued_by}</td></tr>)}</tbody></table></div> : <Empty>No ID card has been issued yet.</Empty>}
      </Card>
    </>
  );
}

export default function IdCards() {
  const [tab, setTab] = useState("student");
  return (
    <div data-testid="erp-id-cards">
      <div className="no-print"><PageHead icon={IdIcon} title="ID Cards" text="Generate one card or many together. Every card issued is recorded with its number, date and time." />
        <div className="erp-tabs" role="tablist">{[["student", "Student ID Card"], ["staff", "Teacher & Staff ID Card"]].map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`id-cards-tab-${k}`}>{label}</button>)}</div></div>
      <CardList key={tab} type={tab} />
    </div>
  );
}
