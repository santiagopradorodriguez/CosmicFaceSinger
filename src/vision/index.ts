export { OneEuroLandmarkFilter3D, type OneEuroOptions } from './oneEuroFilter';
export {
  ProcrustesKabschHeadFrame,
  kabschRotation3x3,
  computeGeometricHeadPose,
  BONY_ANCHOR_INDICES,
  BONY_ANCHOR_WEIGHTS,
  type Vec3,
  type Mat3,
  type HeadPoseAngles,
  type ProcrustesProjectionResult,
} from './procrustesKabsch';
export {
  CANON_REST_DIST_MM,
  DEADBAND_RATIO_CANALES,
  NORM_S_SCALES_6CH,
  NORM_S_WEIGHTS_6CH,
  extractAnatomicalDistancesMm,
  extractEyebrowLift,
  computeRelativeInvariantChannels,
  computeWeightedKinematicNormS,
  FacialChannelExtractor,
  type Channels6,
  type AnatomicalDistancesMm,
  type FacialBaselineStats,
} from './facialChannels';
export {
  GeoSupDecoder,
  VOWELS,
  type TensorSpec,
  type GeoSupModelMetadata,
  type ReferenceProjectionPoint,
  type ReferenceCentroid,
  type ReferenceProjectionsData,
  type DecodedWindowResult,
} from './geoSupDecoder';
export {
  WebcamFaceTracker,
  isMobileUserAgent,
  type WebcamLandmarkFrame,
  type WebcamStartOptions,
} from './webcamTracker';
export {
  VirtualFaceSimulator,
  VIRTUAL_VOWEL_PROFILES,
  type VirtualFaceSnapshot,
} from './virtualFaceSimulator';
