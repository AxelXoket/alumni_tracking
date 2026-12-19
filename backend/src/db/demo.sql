-- Keep every link inside this batch. No real address, password or privileged account is needed.
DO $demo$
DECLARE
  designer uuid := gen_random_uuid();
  engineer uuid := gen_random_uuid();
  analyst uuid := gen_random_uuid();
  lecturer uuid := gen_random_uuid();
  student_a uuid := gen_random_uuid();
  student_b uuid := gen_random_uuid();
  research uuid := gen_random_uuid();
  engineering uuid := gen_random_uuid();
  reporting uuid := gen_random_uuid();
  design uuid := gen_random_uuid();
BEGIN
  INSERT INTO users (id, name, email, role, department, graduation_year, is_alumni, company, job_title) VALUES
    (designer, 'Duru Deniz (Demo)', designer || '@example.invalid', 'alumni', 'Visual Communication', 2021, true, 'Kıyı Studio', 'Product Designer'),
    (engineer, 'Arda Bulut (Demo)', engineer || '@example.invalid', 'alumni', 'Computer Engineering', 2019, true, 'Rıhtım Labs', 'Platform Engineer'),
    (analyst, 'İdil Güney (Demo)', analyst || '@example.invalid', 'alumni', 'Management Information Systems', 2023, true, 'Pusula Atlas', 'Data Analyst'),
    (lecturer, 'Eren Tuna (Demo)', lecturer || '@example.invalid', 'faculty', 'Management Information Systems', NULL, false, NULL, 'Lecturer'),
    (student_a, 'Selin Işık (Demo)', student_a || '@example.invalid', 'student', 'Industrial Engineering', NULL, false, NULL, NULL),
    (student_b, 'Cem Kuzey (Demo)', student_b || '@example.invalid', 'student', 'Computer Engineering', NULL, false, NULL, NULL);

  INSERT INTO job_postings (id, user_id, title, company, city, location, work_mode, employment_type, description, requirements) VALUES
    (research, lecturer, '[Demo] Urban mobility research assistant', 'Campus Mobility Lab', 'Istanbul', 'Beyazıt', 'onsite', 'part_time',
      'Map campus commuting patterns from anonymous survey responses. Meet the research team twice a week.', 'Basic statistics and spreadsheet skills.'),
    (engineering, engineer, '[Demo] Junior backend developer', 'Rıhtım Labs', 'Istanbul', 'Kadıköy', 'hybrid', 'full_time',
      'Build shipment tracking endpoints and write integration tests for a small logistics team.', 'Node.js, PostgreSQL and Git.'),
    (reporting, analyst, '[Demo] Data analytics intern', 'Pusula Atlas', 'Ankara', 'Remote within Türkiye', 'remote', 'internship',
      'Turn weekly public transport data into a dashboard for route planners.', 'SQL and one data visualization tool.'),
    (design, designer, '[Demo] Product designer', 'Kıyı Studio', 'Izmir', 'Alsancak', 'hybrid', 'contract',
      'Redesign a museum ticket kiosk and test the prototype with visitors.', 'A portfolio with an accessible interface.');

  INSERT INTO announcements (publisher_id, author, title, content, category, priority, publication_date) VALUES
    (lecturer, 'Eren Tuna (Demo)', '[Demo] Portfolio review sessions',
      'Bring one project and a short description of your role. Graduates will give feedback in small groups.', 'career', 'high', CURRENT_DATE),
    (lecturer, 'Eren Tuna (Demo)', '[Demo] Alumni coffee hour',
      'Meet graduates working in design, software and operations. Each table will focus on a different first job.', 'event', 'normal', CURRENT_DATE),
    (lecturer, 'Eren Tuna (Demo)', '[Demo] Open data workshop',
      'Explore public ferry schedules in the computer lab. Bring a laptop with a spreadsheet editor.', 'academic', 'normal', CURRENT_DATE);

  INSERT INTO applications (user_id, job_posting_id, status, cover_letter) VALUES
    (student_a, research, 'interview', 'I studied commute times for a class survey.'),
    (student_a, reporting, 'reviewing', 'I built a dashboard for our cycling club.'),
    (student_b, reporting, 'applied', 'I use SQL to compare transit routes.'),
    (student_b, engineering, 'reviewing', 'My final project included a parcel tracking API.');
END
$demo$;
