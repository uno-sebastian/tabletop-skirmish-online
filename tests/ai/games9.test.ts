import { BUILTIN } from '../../src/data/teams';
import { games } from './games';

// Every team after the first nine.
for (let home = 9; home < BUILTIN.length; home++) games(home);
