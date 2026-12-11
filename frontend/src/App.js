import { useState } from "react";
import axios from "axios";
import "@/App.css";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const ASSETS = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/";
const img = {
  logo: `${ASSETS}97faa00faa8d6c94_logo2.jpg`,
  campus: `${process.env.PUBLIC_URL}/campus.webp`,
  classroom: `${process.env.PUBLIC_URL}/classroom.webp`,
  primary: `${ASSETS}8c02923e31a7ea23_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM-2.jpeg`,
  building: `${ASSETS}c74d074fff28c176_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM-3.jpeg`,
  avenue: `${ASSETS}0018d6f4c340cca6_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM.jpeg`,
};

const navItems = [["about", "Our School"], ["academics", "Learning"], ["campus", "Campus"], ["admissions", "Admissions"], ["gallery", "School Life"]];
const learning = [
  ["Strong foundations", "Clear, engaging learning experiences build confident readers, thinkers and problem-solvers."],
  ["Digital classrooms", "Technology and interactive learning make ideas visual, relevant and memorable."],
  ["Experiential learning", "Projects, experiments, activities and collaboration turn curiosity into understanding."],
  ["Character & values", "Respect, responsibility, empathy and integrity are part of everyday school life."],
];
const photos = [
  [img.primary, "Primary school courtyard and classrooms", "Primary School"],
  [img.building, "School building and landscaped frontage", "School Building"],
  [img.avenue, "Tree-lined entrance avenue to the school", "Campus Entrance"],
];
const steps = ["Enquiry", "Campus visit", "Interaction", "Enrollment"];

function Nav() {
  const [open, setOpen] = useState(false);
  return (
    <nav className="nav">
      <div className="wrap navin">
        <a href="#home" data-testid="brand-home-link"><img src={img.logo} className="logo" alt="School of Ethics" /></a>
        <button className="menu-toggle" aria-label="Toggle menu" onClick={() => setOpen(!open)} data-testid="mobile-menu-toggle">☰</button>
        <div className={`links${open ? " open" : ""}`} data-testid="nav-links">
          {navItems.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => setOpen(false)} data-testid={`nav-${id}-link`}>{label}</a>)}
          <a href="#contact" className="navbtn" onClick={() => setOpen(false)} data-testid="nav-enquire-button">Enquire</a>
        </div>
      </div>
    </nav>
  );
}

function EnquiryForm() {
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
    <form onSubmit={submit} data-testid="enquiry-form">
      <h3>Request an enquiry</h3>
      <label>Parent / Guardian Name<input name="name" required minLength={2} placeholder="Your name" data-testid="enquiry-name-input" /></label>
      <label>Phone Number<input name="phone" required minLength={5} placeholder="+91" data-testid="enquiry-phone-input" /></label>
      <label>Child's Class
        <select name="programme" data-testid="enquiry-programme-select">
          <option>Pre-Primary</option><option>Class 1–5</option><option>Class 6–8</option><option>Class 9–10</option><option>Class 11–12</option>
        </select>
      </label>
      <label>Message<textarea name="message" rows="4" placeholder="How can we help?" data-testid="enquiry-message-input" /></label>
      <button className="btn gold" type="submit" disabled={sending} data-testid="enquiry-submit-button">{sending ? "Sending…" : "Send enquiry →"}</button>
      {status === "ok" && <p className="ok" data-testid="enquiry-success">Thank you! Your enquiry has been received. Our admissions team will contact you.</p>}
      {status === "err" && <p className="err" data-testid="enquiry-error">We couldn’t send that just now. Please check the details and try again.</p>}
    </form>
  );
}

function App() {
  return (
    <div className="site">
      <header className="top"><div className="wrap topin"><span>Admissions Open • 2026–27</span><span>info@schoolofethics.in</span></div></header>
      <Nav />
      <main>
        <section className="hero" id="home" style={{ backgroundImage: `url(${img.campus})` }}>
          <div className="shade" />
          <div className="wrap heroin">
            <p className="kicker">SCHOOL OF ETHICS</p>
            <h1>A school for <i>curious minds</i> and good hearts.</h1>
            <p className="lead">A thoughtful, future-ready learning community where children discover their strengths, build character and grow with confidence.</p>
            <div className="actions">
              <a className="btn gold" href="#admissions" data-testid="hero-admissions-button">Explore admissions</a>
              <a className="btn outline" href="#about" data-testid="hero-discover-button">Discover our school</a>
            </div>
          </div>
          <div className="hero-bottom">
            <div><b>01</b><span>Learning with purpose</span></div>
            <div><b>02</b><span>Character in action</span></div>
            <div><b>03</b><span>A community that cares</span></div>
          </div>
        </section>

        <section className="intro section" id="about">
          <div className="wrap introgrid">
            <div><p className="kicker">WELCOME</p><h2>Education is more than what happens in a classroom.</h2></div>
            <div className="introcopy">
              <p>At School of Ethics, we believe every child deserves a learning environment that is ambitious, caring and full of possibility.</p>
              <p>We bring together strong academics, joyful experiences, digital learning, creativity and values that help young people become thoughtful and responsible citizens.</p>
              <a className="arrow" href="#academics" data-testid="intro-approach-link">Our approach <span>→</span></a>
            </div>
          </div>
        </section>

        <section className="feature section" id="academics">
          <div className="wrap">
            <div className="heading">
              <div><p className="kicker">LEARNING</p><h2>Learning that reaches beyond the textbook.</h2></div>
              <p>Purposeful teaching and inspiring experiences help students connect knowledge with the world around them.</p>
            </div>
            <div className="learning-grid">
              {learning.map(([title, text], i) => <article key={title}><span>0{i + 1}</span><h3>{title}</h3><p>{text}</p></article>)}
            </div>
          </div>
        </section>

        <section className="split section">
          <div className="wrap splitgrid">
            <div className="image-card classroom"><img src={img.classroom} alt="Real classroom at School of Ethics" /></div>
            <div className="splitcopy">
              <p className="kicker">THE CLASSROOM</p>
              <h2>Where ideas come alive.</h2>
              <p>Our classrooms are designed to encourage questions, discussion and active participation. We use modern teaching practices while keeping the teacher–student relationship at the heart of learning.</p>
              <div className="mini">
                <div><strong>Curiosity</strong><span>Ask. Explore. Discover.</span></div>
                <div><strong>Confidence</strong><span>Speak. Create. Lead.</span></div>
              </div>
            </div>
          </div>
        </section>

        <section className="campus section" id="campus">
          <div className="wrap">
            <div className="heading">
              <div><p className="kicker">CAMPUS</p><h2>Spaces that invite children to explore.</h2></div>
              <p>From the classroom to outdoor play, every space is part of the learning journey.</p>
            </div>
            <div className="campusgrid">
              <div className="campushero"><img src={img.campus} alt="School of Ethics campus" /><div><span>01 / CAMPUS</span><h3>A place to belong.</h3></div></div>
              <div className="campusnote"><span>02 / EARLY YEARS</span><h3>Play, movement & discovery.</h3><p>A welcoming environment for our youngest learners to learn through play and experience.</p></div>
              <div className="campusnote dark"><span>03 / COMMUNITY</span><h3>Learning together.</h3><p>Shared spaces encourage collaboration, friendships and a strong sense of belonging.</p></div>
            </div>
            <div className="campus-photos">
              {photos.map(([src, alt, caption], i) => <figure key={caption}><img src={src} alt={alt} /><figcaption><span>0{i + 1}</span> {caption}</figcaption></figure>)}
            </div>
          </div>
        </section>

        <section className="quote section">
          <div className="wrap quotein">
            <p className="kicker">OUR PROMISE</p>
            <blockquote>“Every child has a unique light. Our role is to create the conditions in which that light can grow.”</blockquote>
            <p className="by">School of Ethics</p>
          </div>
        </section>

        <section className="admissions section" id="admissions">
          <div className="wrap admission">
            <div><p className="kicker">ADMISSIONS 2026–27</p><h2>Find a school where your child can belong and become.</h2><p>Start with an enquiry, arrange a visit and discover the School of Ethics experience.</p></div>
            <div className="steps">{steps.map((step, i) => <div key={step}><b>0{i + 1}</b><span>{step}</span></div>)}</div>
            <a className="btn gold" href="#contact" data-testid="admissions-start-button">Start an enquiry →</a>
          </div>
        </section>

        <section className="gallery section" id="gallery">
          <div className="wrap">
            <p className="kicker">SCHOOL LIFE</p>
            <h2>A glimpse of our world.</h2>
            <div className="gallerygrid">
              <div className="g campusg"><img src={img.campus} alt="Campus" /></div>
              <div className="g classroomg"><img src={img.classroom} alt="Classroom" /></div>
              <div className="g words"><span>LEARN</span><span>LEAD</span><span>SERVE</span></div>
            </div>
          </div>
        </section>

        <section className="contact section" id="contact">
          <div className="wrap contactgrid">
            <div>
              <p className="kicker">VISIT SCHOOL OF ETHICS</p>
              <h2>Come and see what makes us different.</h2>
              <p>We would be delighted to welcome you for a campus visit or answer your admission questions.</p>
              <div className="address" data-testid="contact-address"><strong>Address</strong><br />S.R.105/2, Kapasi Road, Kangaon,<br />Th. Hinganghat, Dist. Wardha - 442304<br /><br /><strong>Email</strong><br />info@schoolofethics.in</div>
            </div>
            <EnquiryForm />
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap footergrid">
          <div><img src={img.logo} className="flogo" alt="School of Ethics" /><p>A caring, future-ready school committed to knowledge, character and possibility.</p></div>
          <div><h4>Explore</h4>{navItems.slice(0, 4).map(([id, label]) => <a key={id} href={`#${id}`} data-testid={`footer-${id}-link`}>{label}</a>)}</div>
          <div><h4>Connect</h4><a href="#contact" data-testid="footer-contact-link">Contact</a><a href="#gallery" data-testid="footer-gallery-link">School Life</a><a href="https://www.schoolofethics.in/" data-testid="footer-website-link">www.schoolofethics.in</a></div>
        </div>
        <div className="copyright">© 2026 School of Ethics. All rights reserved.</div>
      </footer>
    </div>
  );
}

export default App;
