-- Keep the account service catalog aligned with the ecosystem's canonical www hosts.
-- Existing access grants and service status/visibility are preserved.
insert into public.projects (slug, name, description, icon, url, category, status, visibility)
values
  ('exam_trainer', 'Exam Trainer', 'Подготовка к экзаменам и история попыток.', 'E', 'https://www.exam.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('geotrainer', 'GeoTrainer', 'Географические тесты, карты и прогресс обучения.', 'G', 'https://www.geotrainer.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('terra_incognita', 'Terra Incognita', 'Образовательная игра по географии.', 'T', 'https://www.game.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('tutor', 'Tutor', 'Тьюторская платформа.', 'T', 'https://www.tutor.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('teacher_diary', 'Teacher Diary', 'Электронный дневник учителя.', 'D', 'https://www.teacher.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('web_wiki', 'Wiki', 'Библиотека учебных материалов.', 'W', 'https://www.wiki.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('appointment', 'Appointment', 'Запись на занятия.', 'A', 'https://www.appointment.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('forms', 'Forms', 'Формы, опросы и тесты.', 'F', 'https://www.forms.nmchv.ru/', 'Обучение', 'available', 'public'),
  ('avatar', 'Avatar', 'Единый аватар экосистемы.', 'A', 'https://www.avatar.nmchv.ru/', 'Инструменты', 'available', 'public'),
  ('web', 'NMCHV', 'Главный сайт экосистемы.', 'N', 'https://www.nmchv.ru/', 'Экосистема', 'available', 'public')
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  icon = excluded.icon,
  url = excluded.url,
  category = excluded.category;
