import { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { LogIn, MessageCircle, Phone, X } from "lucide-react";
import "@/App.css";
import { content } from "@/content";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const ASSETS = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/";
const img = {
  logo: `${ASSETS}97faa00faa8d6c94_logo2.jpg`,
  campus: `${process.env.PUBLIC_URL}/campus.webp`,
  classroom: `${process.env.PUBLIC_URL}/classroom.webp`,
  building: `${ASSETS}c74d074fff28c176_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM-3.jpeg`,
  avenue: `${ASSETS}0018d6f4c340cca6_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM.jpeg`,
  playground: `${ASSETS}a29395ae1a647773_Cheerful%20Primary%20School%20Playground.png`,
  sportsPlan: `${ASSETS}8d844b0b663a107d_Symmetrical%20Sports%20Campus%20Site%20Plan.png`,
};

const MAP_QUERY = encodeURIComponent("School of Ethics, Kapasi Road, Kangaon, Hinganghat, Wardha, Maharashtra 442304");
const PHONE = "+91 94047 05804";
const PHONE_LINK = "tel:+919404705804";
const waLink = (text) => `https://wa.me/919404705804?text=${encodeURIComponent(text)}`;
const STEP_NUMBERS = ["358", "321", "321", "298"];
const navIds = ["about", "academics", "campus", "admissions", "gallery"];
const stored = (key, allowed, fallback) => (allowed.includes(localStorage.getItem(key)) ? localStorage.getItem(key) : fallback);

function Nav({ c, toggleLang }) {
  return (
    <nav className="nav">
      <div className="wrap navin">
        <a href="#home" data-testid="brand-home-link"><img src={img.logo} className="logo" alt="School of Ethics" /></a>
        <div className="navright">
          <div className="links" data-testid="nav-links">
            {navIds.map((id) => <a key={id} href={`#${id}`} data-testid={`nav-${id}-link`}>{c.nav[id]}</a>)}
            <a href="#contact" className="navbtn" data-testid="nav-enquire-button">{c.nav.enquire}</a>
          </div>
          <Link className="erp-login" to="/erp" data-testid="erp-login-button"><LogIn size={14} /> {c.nav.erp}</Link>
          <button className="lang-toggle" onClick={toggleLang} data-testid="language-toggle-button">{c.switchLabel}</button>
        </div>
      </div>
    </nav>
  );
}

function EnquiryForm({ f, tid = "enquiry" }) {
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setSending(true);
    try {
      await axios.post(`${API}/enquiries`, Object.fromEntries(new FormData(form)));
      setStatus("ok");
      form.reset();
    } catch {
      setStatus("err");
    } finally {
      setSending(false);
    }
  };
  return (
    <form onSubmit={submit} data-testid={`${tid}-form`}>
      <h3>{f.title}</h3>
      <label>{f.name}<input name="name" required minLength={2} placeholder={f.namePlaceholder} data-testid={`${tid}-name-input`} /></label>
      <label>{f.phone}<input name="phone" required minLength={5} placeholder="+91" data-testid={`${tid}-phone-input`} /></label>
      <label>{f.classLabel}
        <select name="programme" data-testid={`${tid}-programme-select`}>
          {f.classes.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label>{f.message}<textarea name="message" rows="4" placeholder={f.messagePlaceholder} data-testid={`${tid}-message-input`} /></label>
      <button className="btn gold" type="submit" disabled={sending} data-testid={`${tid}-submit-button`}>{sending ? f.sending : f.submit}</button>
      {status === "ok" && <p className="ok" data-testid={`${tid}-success`}>{f.success}</p>}
      {status === "err" && <p className="err" data-testid={`${tid}-error`}>{f.error}</p>}
    </form>
  );
}

function CampusMosaic({ campus }) {
  const tiles = [
    [img.playground, ...campus.features[0], "wide"],
    [img.sportsPlan, ...campus.features[1], "tall"],
    [img.building, ...campus.photos[1], ""],
    [img.avenue, ...campus.photos[2], ""],
  ];
  return (
    <div className="mosaic" data-testid="campus-mosaic">
      {tiles.map(([src, caption, alt, size], i) => (
        <figure key={caption} className={size}><img src={src} alt={alt} loading="lazy" /><figcaption><span>{`0${i + 1}`}</span>{caption}</figcaption></figure>
      ))}
    </div>
  );
}

export default function Site() {
  const [lang, setLang] = useState(() => stored("lang", ["en", "mr"], "en"));
  const c = content[lang];
  useEffect(() => { localStorage.setItem("lang", lang); document.documentElement.lang = lang; }, [lang]);
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const toggleLang = () => setLang(lang === "en" ? "mr" : "en");
  return (
    <div className={`site ${lang}`} data-testid="site-root">
      <header className="top"><div className="wrap topin"><button type="button" className="toplink" onClick={() => setEnquiryOpen(true)} data-testid="topbar-message">{c.topbar} →</button><span><Link to="/erp" className="toplogin" data-testid="topbar-erp-login"><LogIn size={12} /> {c.nav.erp}</Link> &nbsp;•&nbsp; <a href={PHONE_LINK} data-testid="topbar-phone-link">{PHONE}</a> &nbsp;•&nbsp; info@schoolofethics.in</span></div></header>
      <Nav c={c} toggleLang={toggleLang} />
      <main>
        <section className="hero" id="home">
          <div className="hero-copy">
            <button type="button" className="badge" onClick={() => setEnquiryOpen(true)} data-testid="hero-admissions-badge"><i />{c.topbar}</button>
            <p className="kicker">{c.hero.kicker}</p>
            <h1 data-testid="hero-title">{c.hero.title[0]}<i>{c.hero.title[1]}</i>{c.hero.title[2]}</h1>
            <p className="lead">{c.hero.lead}</p>
            <div className="actions">
              <a className="btn gold" href="#admissions" data-testid="hero-admissions-button">{c.hero.primary}</a>
              <a className="btn outline" href="#about" data-testid="hero-discover-button">{c.hero.secondary}</a>
            </div>
          </div>
          <div className="hero-media"><img src={img.campus} alt={c.campus.heroAlt} /></div>
        </section>
        <div className="strip">
          <div className="wrap stripin">{c.hero.points.map((point, i) => <div key={point}><b>{`0${i + 1}`}</b><span>{point}</span></div>)}</div>
        </div>

        <section className="intro section" id="about">
          <div className="wrap">
            <p className="kicker">{c.intro.kicker}</p>
            <h2>{c.intro.title}</h2>
            <div className="introcols">{c.intro.paragraphs.map((text) => <p key={text}>{text}</p>)}</div>
            <a className="arrow" href="#academics" data-testid="intro-approach-link">{c.intro.link} <span>→</span></a>
          </div>
        </section>

        <section className="feature section" id="academics">
          <div className="wrap featuregrid">
            <div className="featurehead">
              <p className="kicker">{c.learning.kicker}</p>
              <h2>{c.learning.title}</h2>
              <p>{c.learning.text}</p>
            </div>
            <div className="learning-grid">
              {c.learning.items.map(([title, text], i) => <article key={title}><span>{`0${i + 1}`}</span><h3>{title}</h3><p>{text}</p></article>)}
            </div>
          </div>
        </section>

        <section className="split section">
          <div className="wrap splitgrid">
            <div className="splitcopy">
              <p className="kicker">{c.classroom.kicker}</p>
              <h2>{c.classroom.title}</h2>
              <p>{c.classroom.text}</p>
              <div className="mini">
                {c.classroom.minis.map(([title, text]) => <div key={title}><strong>{title}</strong><span>{text}</span></div>)}
              </div>
            </div>
            <div className="image-card"><img src={img.classroom} alt={c.classroom.alt} /></div>
          </div>
        </section>

        <section className="campus section" id="campus">
          <div className="wrap">
            <div className="heading">
              <div><p className="kicker">{c.campus.kicker}</p><h2>{c.campus.title}</h2></div>
              <p>{c.campus.text}</p>
            </div>
            <div className="campushero"><img src={img.campus} alt={c.campus.heroAlt} /><div><span>{c.campus.heroTag}</span><h3>{c.campus.heroTitle}</h3></div></div>
            <div className="campusnotes">
              {c.campus.notes.map(([tag, title, text], i) => <div key={tag} className={`campusnote${i ? " deep" : ""}`}><span>{tag}</span><h3>{title}</h3><p>{text}</p></div>)}
            </div>
            <CampusMosaic campus={c.campus} />
          </div>
        </section>

        <section className="quote section">
          <div className="wrap quotein">
            <p className="kicker">{c.quote.kicker}</p>
            <blockquote data-testid="promise-quote">{c.quote.text}</blockquote>
            <p className="by">{c.quote.by}</p>
          </div>
        </section>

        <section className="admissions section" id="admissions">
          <div className="wrap">
            <div className="admissionhead">
              <div><p className="kicker">{c.admissions.kicker}</p><h2>{c.admissions.title}</h2></div>
              <div><p>{c.admissions.text}</p><a className="btn gold" href="#contact" data-testid="admissions-start-button">{c.admissions.cta}</a></div>
            </div>
            <div className="steps">{c.admissions.steps.map((step, i) => <div key={step}><b>{STEP_NUMBERS[i]}</b><span>{step}</span></div>)}</div>
            <div className="admitdetails" data-testid="admission-details">
              {c.admissions.details.map(([title, items]) => <article key={title}><h3>{title}</h3><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></article>)}
            </div>
            <div className="admitcontact">
              <a className="btn outline" href={PHONE_LINK} data-testid="admissions-call-button"><Phone size={15} /> {c.admissions.call} {PHONE}</a>
              <a className="btn whatsapp" href={waLink(c.admissions.whatsappText)} target="_blank" rel="noreferrer" data-testid="admissions-whatsapp-button"><MessageCircle size={15} /> {c.admissions.whatsapp}</a>
            </div>
          </div>
        </section>

        <section className="gallery section" id="gallery">
          <div className="wrap">
            <p className="kicker">{c.gallery.kicker}</p>
            <h2>{c.gallery.title}</h2>
            <div className="gallerygrid">
              <div className="g"><img src={img.campus} alt={c.gallery.campusAlt} /></div>
              <div className="g words">{c.gallery.words.map((word) => <span key={word}>{word}</span>)}</div>
              <div className="g"><img src={img.classroom} alt={c.gallery.classroomAlt} /></div>
            </div>
          </div>
        </section>

        <section className="contact section" id="contact">
          <div className="wrap contactgrid">
            <div>
              <p className="kicker">{c.contact.kicker}</p>
              <h2>{c.contact.title}</h2>
              <p>{c.contact.text}</p>
              <div className="infocards" data-testid="contact-address">
                <div><strong>{c.contact.addressLabel}</strong><span>{c.contact.address[0]}<br />{c.contact.address[1]}</span></div>
                <div><strong>{c.contact.emailLabel}</strong><span>info@schoolofethics.in</span></div>
                <div><strong>{c.contact.phoneLabel}</strong><span><a href={PHONE_LINK} data-testid="contact-phone-link">{PHONE}</a></span></div>
              </div>
            </div>
            <EnquiryForm f={c.form} />
          </div>
          <div className="wrap mapwrap" data-testid="school-map">
            <iframe title={c.contact.mapTitle} src={`https://www.google.com/maps?q=${MAP_QUERY}&hl=${lang}&z=14&output=embed`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
            <a className="btn gold" href={`https://www.google.com/maps/search/?api=1&query=${MAP_QUERY}`} target="_blank" rel="noreferrer" data-testid="open-google-maps-link">{c.contact.mapLink}</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap footergrid">
          <div><img src={img.logo} className="flogo" alt="School of Ethics" /><p>{c.footer.about}</p></div>
          <div><h4>{c.footer.explore}</h4>{navIds.slice(0, 4).map((id) => <a key={id} href={`#${id}`} data-testid={`footer-${id}-link`}>{c.nav[id]}</a>)}</div>
          <div><h4>{c.footer.connect}</h4><a href="#contact" data-testid="footer-contact-link">{c.footer.contact}</a><a href="#gallery" data-testid="footer-gallery-link">{c.nav.gallery}</a><a href={PHONE_LINK} data-testid="footer-phone-link">{PHONE}</a><a href="https://www.schoolofethics.in/" data-testid="footer-website-link">www.schoolofethics.in</a></div>
        </div>
        <div className="copyright">{c.footer.rights}</div>
      </footer>
      {enquiryOpen && (
        <div className="enq-overlay" onClick={() => setEnquiryOpen(false)} data-testid="admission-enquiry-modal">
          <div className="contact enq-box" role="dialog" aria-modal="true" aria-label={c.topbar} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="enq-close" onClick={() => setEnquiryOpen(false)} aria-label="Close" data-testid="admission-enquiry-close"><X size={18} /></button>
            <p className="kicker">{c.topbar}</p>
            <EnquiryForm f={c.form} tid="modal-enquiry" />
            <Link to="/erp" className="enq-login" data-testid="admission-enquiry-erp-login"><LogIn size={14} /> {c.nav.erp}</Link>
          </div>
        </div>
      )}
      <a className="wa-float" href={waLink(c.admissions.whatsappText)} target="_blank" rel="noreferrer" aria-label={c.admissions.whatsapp} data-testid="whatsapp-float-button"><MessageCircle size={22} /><span>{c.admissions.whatsapp}</span></a>
    </div>
  );
}

