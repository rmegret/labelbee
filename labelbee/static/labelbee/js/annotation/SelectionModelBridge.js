/*
 * Bridge between the classic scripts and the ES module SelectionModel.js (refactor slice 6, ADR 0009 section 0b): builds the
 * page's selection (no global since step 16g: the modules import it from here).
 */
import { SelectionModel } from './SelectionModel.js';
import { events } from './AnnotationStore.js';

export const selection = new SelectionModel(events);
