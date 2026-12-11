# School of Ethics Website

## Original problem statement
Build a complete modern School of Ethics website with a responsive homepage, About/principal story, academics, campus, pre-primary playground, digital classrooms, Admissions 2026–27, gallery, contact section, enquiry form, mobile navigation, animations, and modern styling.

## Architecture decisions
- React single-page marketing experience with Framer Motion section reveals and Lenis smooth scrolling.
- FastAPI endpoint `/api/enquiries` stores enquiry submissions in the existing MongoDB connection.
- Interim campus imagery uses the approved image references until school-owned photos are supplied.
- Premium editorial art direction uses Playfair Display, DM Sans, navy/cream/gold/coral/sage palette, bento learning layout, marquee, custom mark, and parallax hero image.

## Implemented
- Responsive School of Ethics homepage with kinetic masked-line hero, original circular “e” mark, navigation, mobile menu, and smooth anchor navigation.
- Story, values, learning bento, campus, playground, admissions, contact, footer, and enquiry sections with responsive styling and motion.
- Enquiry form validates required fields, posts to FastAPI, persists in MongoDB, and confirms success with toast and inline state.
- Fixed section anchor forwarding so all desktop/mobile/CTA navigation targets work.

## Prioritized backlog
- P0: Connect enquiry submissions to the owner’s provided email address once recipient and email delivery preference are supplied.
- P1: Replace interim image references with the school’s own campus and student photography.
- P2: Add a real school film/video and richer gallery lightbox interactions.
## Update — Dec 11, 2026: real logo and school photos
- Header/footer now use the school's uploaded logo (public asset URL) instead of the interim "e" mark; page title set to "School of Ethics".
- Real photos in place: hero (main building at dusk), learning bento large card (Primary School block), campus section (palm avenue).
- Mobile hero restacked so the photo sits below the copy instead of overlapping it.
- STILL INTERIM STOCK: "Many voices" students card and pre-primary playground image (no real photos supplied yet).
- Backlog: P1 real student/classroom/playground photos; P1 enquiry email delivery (recipient address not yet provided); P2 favicon from logo, real address/phone.
