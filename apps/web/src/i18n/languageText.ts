import { text } from "./language.js";

export const languageText = {
  label: text("Язык интерфейса", "Interface language"),
  russian: text("Русский", "Русский"),
  english: text("English", "English"),
  apply: text("Применить язык", "Apply language"),
  reload: text(
    "Страница перезагрузится. Сохраните изменения перед сменой языка.",
    "The page will reload. Save your changes before switching languages."
  ),
  unavailable: text(
    "Разрешите сохранение данных сайта в браузере и попробуйте снова.",
    "Allow this site to store data in your browser and try again."
  )
};
