/*
 * The namespaces of all the modules of the labelbee page, for quick checks from the browser console: `debug_modules()`
 * (defined by labelbeeBridge.js) returns this object, e.g. `debug_modules().ChronoState.chronoState`. Console only: page code
 * and tests import the module they need. A new module is added here (test_h_debug_globals.py compares the list with the files).
 * `DuckDB.js` and `SQLiteDB.js` belong to other pages.
 */
import * as AnnotationStore from './annotation/AnnotationStore.js';
import * as AnnotationStoreBridge from './annotation/AnnotationStoreBridge.js';
import * as DebugGlobals from './annotation/DebugGlobals.js';
import * as Events from './annotation/Events.js';
import * as IdConflict from './annotation/IdConflict.js';
import * as Labels from './annotation/Labels.js';
import * as Model from './annotation/Model.js';
import * as Refresh from './annotation/Refresh.js';
import * as RefreshBridge from './annotation/RefreshBridge.js';
import * as SelectionModel from './annotation/SelectionModel.js';
import * as SelectionModelBridge from './annotation/SelectionModelBridge.js';
import * as WrongId from './annotation/WrongId.js';
import * as Chrono from './chrono/Chrono.js';
import * as ChronoAxes from './chrono/ChronoAxes.js';
import * as ChronoControlInteraction from './chrono/ChronoControlInteraction.js';
import * as ChronoControls from './chrono/ChronoControls.js';
import * as ChronoData from './chrono/ChronoData.js';
import * as ChronoDragControl from './chrono/ChronoDragControl.js';
import * as ChronoRender from './chrono/ChronoRender.js';
import * as ChronoState from './chrono/ChronoState.js';
import * as ChronoUtils from './chrono/ChronoUtils.js';
import * as ListenerBag from './chrono/ListenerBag.js';
import * as VideoCacheStatus from './chrono/VideoCacheStatus.js';
import * as VideoKeyframes from './chrono/VideoKeyframes.js';
import * as PageObjects from './core/PageObjects.js';
import * as EventRows from './derive/EventRows.js';
import * as FlatTracks from './derive/FlatTracks.js';
import * as TagIntervals from './derive/TagIntervals.js';
import * as AnnotationCodec from './codecs/AnnotationCodec.js';
import * as CsvSchemas from './codecs/CsvSchemas.js';
import * as Decode from './codecs/Decode.js';
import * as Export from './codecs/Export.js';
import * as EditActions from './commands/EditActions.js';
import * as Load from './commands/Load.js';
import * as LoadFromFile from './commands/LoadFromFile.js';
import * as LoadFromServer from './commands/LoadFromServer.js';
import * as SaveToFile from './commands/SaveToFile.js';
import * as SaveToServer from './commands/SaveToServer.js';
import * as Alerts from './core/Alerts.js';
import * as ChoiceDialog from './dialogs/ChoiceDialog.js';
import * as FileHead from './core/FileHead.js';
import * as HashState from './core/HashState.js';
import * as Notifier from './core/Notifier.js';
import * as RefreshInstrumentBridge from './core/RefreshInstrumentBridge.js';
import * as StatusWidget from './core/StatusWidget.js';
import * as Utils from './core/Utils.js';
import * as EventsCSVManualFilePicker from './dialogs/EventsCSVManualFilePicker.js';
import * as FilePickerFromServerDialog from './dialogs/FilePickerFromServerDialog.js';
import * as FromServerDialog from './dialogs/FromServerDialog.js';
import * as IdChangeDialog from './dialogs/IdChangeDialog.js';
import * as LabelListFromServerDialog from './dialogs/LabelListFromServerDialog.js';
import * as NotificationCenter from './dialogs/NotificationCenter.js';
import * as ChoiceMenu from './form/ChoiceMenu.js';
import * as SwapIdDialog from './dialogs/SwapIdDialog.js';
import * as TimelineDialog from './dialogs/TimelineDialog.js';
import * as WrongIdDialog from './dialogs/WrongIdDialog.js';
import * as EventsNotes from './form/EventsNotes.js';
import * as EventTree from './form/EventTree.js';
import * as Form from './form/Form.js';
import * as VisitControl from './form/VisitControl.js';
import * as Csrf from './io/Csrf.js';
import * as LocalFile from './io/LocalFile.js';
import * as ServerIO from './io/ServerIO.js';
import * as labelBee from './labelBee.js';
import * as ChronoLayout from './layout/ChronoLayout.js';
import * as FitControls from './layout/FitControls.js';
import * as NavMenu from './layout/NavMenu.js';
import * as PanelRows from './layout/PanelRows.js';
import * as ShowHide from './layout/ShowHide.js';
import * as SplitLayout from './layout/SplitLayout.js';
import * as TouchResize from './layout/TouchResize.js';
import * as VideoSettings from './layout/VideoSettings.js';
import * as BeeRect from './overlay/BeeRect.js';
import * as Drawing from './overlay/Drawing.js';
import * as LongPress from './overlay/LongPress.js';
import * as Mouse from './overlay/Mouse.js';
import * as SelectedAnnotation from './overlay/SelectedAnnotation.js';
import * as Overlay from './overlay/Overlay.js';
import * as OverlayOptions from './overlay/OverlayOptions.js';
import * as TimelinePicker from './overlay/TimelinePicker.js';
import * as Transform from './overlay/Transform.js';
import * as SelectionControl from './SelectionControl.js';
import * as Login from './session/Login.js';
import * as FirstFrameImage from './video/FirstFrameImage.js';
import * as HoverControl from './video/HoverControl.js';
import * as VideoCache from './video/VideoCache.js';
import * as VideoCanvas from './video/VideoCanvas.js';
import * as VideoPlay from './video/VideoPlay.js';
import * as SeekDecoder from './video/SeekDecoder.js';
import * as VideoControl from './video/VideoControl.js';
import * as VideoInfo from './video/VideoInfo.js';
import * as VideoList from './video/VideoList.js';
import * as VideoSession from './video/VideoSession.js';
import * as VideoPageWiring from './core/VideoPageWiring.js';
import * as FrameViews from './core/FrameViews.js';
import * as VideoListBrowser from './dialogs/VideoListBrowser.js';
import * as ZoomView from './zoom/ZoomView.js';

export const DEBUG_MODULES = Object.freeze({
  AnnotationStore, AnnotationStoreBridge, DebugGlobals, Events, IdConflict, Labels, Model, Refresh, RefreshBridge, SelectionModel,
  SelectionModelBridge, WrongId, Chrono, ChronoAxes, ChronoControlInteraction, ChronoControls, ChronoData,
  ChronoDragControl, ChronoRender, ChronoState, ChronoUtils, ListenerBag, VideoCacheStatus, VideoKeyframes,
  PageObjects, AnnotationCodec, CsvSchemas, Decode, Export, EditActions, Load, LoadFromFile, LoadFromServer, SaveToFile,
  SaveToServer, Alerts, ChoiceDialog, HashState, Notifier, RefreshInstrumentBridge, StatusWidget, Utils, EventsCSVManualFilePicker,
  FilePickerFromServerDialog, VideoListBrowser, FromServerDialog, IdChangeDialog, LabelListFromServerDialog, NotificationCenter, ChoiceMenu, SwapIdDialog, TimelineDialog, WrongIdDialog, EventsNotes, EventTree, Form, VisitControl,
  Csrf, LocalFile, ServerIO, labelBee, ChronoLayout, FitControls, NavMenu, PanelRows, ShowHide, SplitLayout, TouchResize,
  VideoSettings, BeeRect, Drawing, LongPress, Mouse, SelectedAnnotation, Overlay, OverlayOptions, TimelinePicker, Transform, SelectionControl, Login,
  HoverControl, VideoCache, VideoCanvas, VideoPlay, SeekDecoder, VideoControl, VideoInfo, VideoList, ZoomView, FileHead, FirstFrameImage,
  EventRows, FlatTracks, TagIntervals, FrameViews, VideoPageWiring, VideoSession,
});
