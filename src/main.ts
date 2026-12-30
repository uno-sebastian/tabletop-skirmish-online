import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import './style.css';
import { startApp } from './ui/app';
import { watchErrors } from './ui/crash';
import { showProblem } from './ui/problems';

// First of all, so that nothing that breaks goes unnoticed.
watchErrors(showProblem);
startApp(document.getElementById('app')!);
