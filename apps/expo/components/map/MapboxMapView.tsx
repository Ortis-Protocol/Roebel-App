import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { PROGRESSIVE_BLUR_SUPPORTED, ProgressiveBlurEdges } from '@/components/ProgressiveBlurEdges';
import { useTheme } from '@/context/ThemeContext';
import {
  ROEBEL_CENTER,
  DEFAULT_ZOOM,
  MIN_ZOOM,
  MAX_ZOOM,
  PIN_GROUP_RADIUS,
} from '@/lib/map/constants';
import type { MapFeatureProperties, MapGeoJSON } from '@/lib/map/geojson';
import { BASE_LABEL_LAYER_ID, baseLabelFilter } from '@/lib/map/base-labels';
import { boundsSpanMeters, groupPins, type PinGroup } from '@/lib/map/clusters';
import MapPinGroup from './MapPinGroup';
import { EMOJI_IMAGE_POINTS, MARKER_IMAGES, emojiImagesFor } from '@/lib/map/markers';
import { useMarkerArt } from '@/lib/map/marker-art';
import type { MapEntityType } from '@/lib/types';
import { Mapbox } from '@/lib/map/mapbox';
import {
  TOWN3D_GLOBE_FROM_ZOOM,
  TOWN3D_MIN_ZOOM,
  town3dOnPlate,
  town3dScaleAtZoom,
  town3dTapTarget,
  TOWN3D_NEAR_PITCH,
  TOWN3D_NEAR_ZOOM,
  town3dStyleJSON,
  type Town3d,
} from '@/lib/map/town3d';

type Props = {
  geojson: MapGeoJSON;
  /** Height of the band at the bottom that goes soft under the map's chrome (Android 13+). */
  blurBottom?: number;
  onMarkerPress: (id: string, entityType: MapEntityType) => void;
  flyToCoordinate?: [number, number] | null; // [lng, lat]
  // fid ("entityType-id") of the currently selected pin — gets an accent ring
  selectedFeatureId?: string | null;
  vehiclesGeoJSON?: GeoJSON.FeatureCollection<GeoJSON.Point> | null;
  onVehiclePress?: (departureId: string) => void;
  // Remote custom pin images keyed by feature fid (markerImagesFromIcons);
  // registered next to the bundled MARKER_IMAGES.
  markerImages?: Record<string, { uri: string; scale: number }>;
  // A group whose members sit (almost) on the same spot — zooming can't
  // pull them apart, so the screen lists them instead.
  onGroupList?: (members: MapFeatureProperties[]) => void;
  // Set = 3D view: the town plate model replaces the flat base map
  // (lib/map/town3d). Pins, groups and vehicles stay as they are.
  town3d?: Town3d | null;
};

/** Zoom is tracked in half steps so groups re-form a few times per zoom, not every frame. */
const ZOOM_STEP = 0.5;
/** Below this ground span a group can't be separated by zooming in. */
const INSEPARABLE_METERS = 25;
/** The 3D plate is rescaled in these zoom steps while it stands on the globe. */
const TOWN3D_SCALE_STEP = 0.125;
// Painted sky behind the globe (generated artwork, see the commit that added it).
const TOWN3D_SKY_LIGHT = require('@/assets/images/map/town3d-sky-light.jpg');
const TOWN3D_SKY_DARK = require('@/assets/images/map/town3d-sky-dark.jpg');
const NO_PINS: MapGeoJSON = { type: 'FeatureCollection', features: [] };

// Marker circle radius / emoji text size / PNG icon scale per size class
const PIN_RADIUS = ['match', ['get', 'size'], 'sm', 11, 'md', 15, 'lg', 21, 15];
// Pin icons are images (see emojiImagesFor), sized in points / EMOJI_IMAGE_POINTS.
const EMOJI_ICON_SIZE = [
  'match',
  ['get', 'size'],
  'sm', 15 / EMOJI_IMAGE_POINTS,
  'md', 21 / EMOJI_IMAGE_POINTS,
  'lg', 30 / EMOJI_IMAGE_POINTS,
  21 / EMOJI_IMAGE_POINTS,
];
const ICON_SCALE = ['match', ['get', 'size'], 'sm', 0.25, 'md', 0.35, 'lg', 0.5, 0.35];
const LABEL_FONT = ['DIN Pro Medium', 'Arial Unicode MS Regular'];

// Lower sort keys are placed first, so the highest rank wins a label collision.
const LABEL_SORT_KEY = ['-', 0, ['get', 'rank']];
const HAS_IMAGE = ['has', 'markerImage'];
const NO_IMAGE = ['!', ['has', 'markerImage']];

export default function MapboxMapView({
  geojson,
  onMarkerPress,
  flyToCoordinate,
  selectedFeatureId,
  vehiclesGeoJSON,
  onVehiclePress,
  markerImages,
  onGroupList,
  town3d,
  blurBottom = 0,
}: Props) {
  const { isDark, colors } = useTheme();
  const cameraRef = useRef<any>(null);
  const [zoomStep, setZoomStep] = useState(DEFAULT_ZOOM);
  // 3D view only: the camera zoom while it is further out than the plate's
  // true scale, in fine steps (drives the plate's size on the globe).
  const [globeZoom, setGlobeZoom] = useState(TOWN3D_GLOBE_FROM_ZOOM);

  // Nearby pins become photo-stack groups (lib/map/clusters). The selected
  // pin always stays on its own so its accent ring is visible.
  // 3D view: only what stands on the plate. Around it there is no map, so a
  // pin or vehicle outside would hang in the sky.
  const pins = useMemo<MapGeoJSON>(
    () =>
      town3d
        ? { ...geojson, features: geojson.features.filter((f) => town3dOnPlate(town3d, f.geometry.coordinates)) }
        : geojson,
    [geojson, town3d]
  );
  const vehicles = useMemo(
    () =>
      town3d && vehiclesGeoJSON
        ? {
            ...vehiclesGeoJSON,
            features: vehiclesGeoJSON.features.filter((f) => town3dOnPlate(town3d, f.geometry.coordinates)),
          }
        : vehiclesGeoJSON,
    [vehiclesGeoJSON, town3d]
  );
  const { singles, groups } = useMemo(
    () => groupPins(pins, zoomStep, PIN_GROUP_RADIUS, selectedFeatureId),
    [pins, zoomStep, selectedFeatureId]
  );

  const zoomRef = useRef(DEFAULT_ZOOM);
  // Places with a pin of ours lose their base map label (lib/map/base-labels).
  const placeLabelFilter = useMemo(() => baseLabelFilter(geojson, isDark), [geojson, isDark]);

  const handleCameraChanged = useCallback((state: any) => {
    const zoom = state?.properties?.zoom;
    if (typeof zoom !== 'number') return;
    zoomRef.current = zoom;
    const step = Math.floor(zoom / ZOOM_STEP) * ZOOM_STEP;
    setZoomStep((prev) => (prev === step ? prev : step));
    const globe =
      Math.round(Math.min(zoom, TOWN3D_GLOBE_FROM_ZOOM) / TOWN3D_SCALE_STEP) * TOWN3D_SCALE_STEP;
    setGlobeZoom((prev) => (prev === globe ? prev : globe));
  }, []);

  // 3D view: one tap anywhere but on a pin flies down into the town.
  const handleTownTap = useCallback(
    (feature: any) => {
      if (!town3d) return;
      const c = feature?.geometry?.coordinates;
      const tapped: [number, number] | null =
        Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' ? [c[0], c[1]] : null;
      const target = town3dTapTarget(town3d, zoomRef.current, tapped);
      if (!target) return;
      cameraRef.current?.setCamera({
        centerCoordinate: target,
        zoomLevel: TOWN3D_NEAR_ZOOM,
        pitch: TOWN3D_NEAR_PITCH,
        animationDuration: 1600,
        animationMode: 'flyTo',
      });
    },
    [town3d]
  );

  const handleGroupPress = useCallback(
    (group: PinGroup) => {
      const inseparable =
        boundsSpanMeters(group.bounds) < INSEPARABLE_METERS || zoomStep >= MAX_ZOOM - ZOOM_STEP;
      if (inseparable) {
        onGroupList?.(group.members);
        return;
      }
      const [[minLon, minLat], [maxLon, maxLat]] = group.bounds;
      // Generous bottom padding: the category row and buttons cover it.
      cameraRef.current?.fitBounds([maxLon, maxLat], [minLon, minLat], [140, 70, 280, 70], 600);
    },
    [onGroupList, zoomStep]
  );

  const art = useMarkerArt();
  const emojiImages = useMemo(
    () => ({
      ...emojiImagesFor(geojson.features, art),
      ...emojiImagesFor((vehiclesGeoJSON?.features ?? []) as any, art),
    }),
    [geojson, vehiclesGeoJSON, art]
  );

  // Outdoors style is more vibrant for the Müritz Nationalpark setting
  // (terrain, parks, water in color); fall back to Light/Dark for monochrome.
  const styleURL = Mapbox
    ? isDark
      ? Mapbox.StyleURL.Dark
      : Mapbox.StyleURL.Outdoors || Mapbox.StyleURL.Light
    : '';

  // 3D view: no base map, only ground colour and a sun (see town3dStyleJSON).
  const town3dStyle = useMemo(() => (town3d ? town3dStyleJSON(isDark) : undefined), [town3d, isDark]);
  const town3dShape = useMemo(
    () =>
      town3d
        ? ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: town3d.center },
          } as GeoJSON.Feature<GeoJSON.Point>)
        : null,
    [town3d]
  );
  // Pins sit at ground level between the houses; without this a roof in
  // front of a pin would hide it completely.
  const overModel = town3d ? { iconOcclusionOpacity: 1, textOcclusionOpacity: 1 } : null;
  // On the globe the plate is drawn many times its real size, so pins at
  // their true positions would all sit on one spot under it.
  const onGlobe = !!town3d && globeZoom < TOWN3D_GLOBE_FROM_ZOOM;
  const town3dScale = town3d ? town3d.scale * town3dScaleAtZoom(globeZoom) : 1;

  React.useEffect(() => {
    if (flyToCoordinate && cameraRef.current) {
      cameraRef.current.setCamera({
        centerCoordinate: flyToCoordinate,
        zoomLevel: 15,
        animationDuration: 1000,
        animationMode: 'flyTo',
      });
    }
  }, [flyToCoordinate]);

  const handleVehiclePress = useCallback(
    (e: any) => {
      const feature = e.features?.[0];
      const id = feature?.properties?.id;
      if (id && onVehiclePress) onVehiclePress(id);
    },
    [onVehiclePress]
  );

  const handleEntityPress = useCallback(
    (e: any) => {
      const feat = e.features?.[0];
      if (!feat) return;
      const props = feat.properties ?? {};
      if (props.id && props.entityType) {
        onMarkerPress(props.id, props.entityType as MapEntityType);
      }
    },
    [onMarkerPress]
  );

  // If Mapbox isn't available (Expo Go), render nothing — parent shows fallback
  if (!Mapbox) return null;

  // Theme-aware layer colors (Mapbox styles need literal values, not tokens)
  const pinBg = isDark ? '#2d2e31' : '#ffffff';
  const pinStroke = isDark ? '#5f6368' : '#E5E7EB';
  const labelColor = isDark ? '#e8eaed' : '#111827';
  const labelHalo = isDark ? '#18191B' : '#ffffff';
  const accent = colors.primary;

  return (
    <ProgressiveBlurEdges style={styles.container} bottom={blurBottom}>
    <View style={styles.container}>
      {/* Keyed by mode: switching the style under mounted sources left the
          model layer without its source ("Source … is not in style"), so the
          map is built fresh for each mode and opens on that mode's camera. */}
      {town3d ? (
        <Image
          source={isDark ? TOWN3D_SKY_DARK : TOWN3D_SKY_LIGHT}
          // Explicit size: with the edges alone the picture kept its own
          // pixel size and showed only its top-left corner, far too large.
          style={styles.sky}
          resizeMode="cover"
          accessible={false}
        />
      ) : null}
      <Mapbox.MapView
        key={town3d ? 'town-3d' : 'map'}
        // See-through map (a texture view on Android): the painted sky behind
        // shows where the 3D style leaves space. `transparent` is missing from
        // the older map library's types on the Röbel line, hence the cast.
        {...(town3d ? ({ transparent: true, surfaceView: false } as any) : null)}
        // The blur only reaches a texture view, never a SurfaceView.
        {...(PROGRESSIVE_BLUR_SUPPORTED && blurBottom > 0 ? { surfaceView: false } : null)}
        onPress={town3d ? handleTownTap : undefined}
        style={styles.map}
        styleURL={town3dStyle ? undefined : styleURL}
        styleJSON={town3dStyle}
        projection={town3d ? 'globe' : 'mercator'}
        logoEnabled={false}
        attributionEnabled={false}
        compassEnabled={false}
        scaleBarEnabled={false}
        onCameraChanged={handleCameraChanged}
      >
        <Mapbox.Camera
          ref={cameraRef}
          defaultSettings={
            town3d
              ? {
                  centerCoordinate: town3d.center,
                  zoomLevel: town3d.zoom,
                  pitch: town3d.pitch,
                  heading: town3d.bearing,
                }
              : { centerCoordinate: ROEBEL_CENTER, zoomLevel: DEFAULT_ZOOM }
          }
          minZoomLevel={town3d ? TOWN3D_MIN_ZOOM : MIN_ZOOM}
          maxZoomLevel={MAX_ZOOM}
          animationMode="flyTo"
          animationDuration={1000}
        />

        <Mapbox.Images images={{ ...emojiImages, ...MARKER_IMAGES, ...(markerImages ?? {}) }} />

        {/* Mapbox's own place labels, minus the places we draw as pins. The 3D
            view has no base map and so no such layer. */}
        {town3d ? null : (
          <Mapbox.SymbolLayer
            id={BASE_LABEL_LAYER_ID}
            existing
            filter={placeLabelFilter as any}
            style={{}}
          />
        )}

        {/* The town plate. Declared before the pins so they draw over it. */}
        {town3d && town3dShape && Mapbox.Models && Mapbox.ModelLayer ? (
          <>
            <Mapbox.Models
              models={
                town3d.detailUrl
                  ? { 'town-3d': town3d.url, 'town-3d-detail': town3d.detailUrl }
                  : { 'town-3d': town3d.url }
              }
            />
            {/* One coarse tile level: at finer levels the model vanished as
                soon as the tile holding its anchor point left the screen. */}
            <Mapbox.ShapeSource id="town-3d-source" shape={town3dShape} maxZoomLevel={4} buffer={256}>
              <Mapbox.ModelLayer
                id="town-3d-model"
                style={{
                  modelId: 'town-3d',
                  modelScale: [town3dScale, town3dScale, town3dScale],
                  modelScaleTransition: { duration: 120, delay: 0 },
                  modelRotation: [0, 0, town3d.rotation],
                  modelTranslation: [0, 0, town3d.elevation],
                  modelType: 'common-3d',
                  modelCastShadows: true,
                  modelReceiveShadows: true,
                }}
              />
              {/* Windows and doors, close up only (see Town3d.detailUrl). */}
              {town3d.detailUrl ? (
                <Mapbox.ModelLayer
                  id="town-3d-detail"
                  minZoomLevel={town3d.detailFromZoom}
                  style={{
                    modelId: 'town-3d-detail',
                    modelScale: [town3dScale, town3dScale, town3dScale],
                    modelScaleTransition: { duration: 120, delay: 0 },
                    modelRotation: [0, 0, town3d.rotation],
                    modelTranslation: [0, 0, town3d.elevation],
                    modelType: 'common-3d',
                    modelCastShadows: false,
                    modelReceiveShadows: true,
                  }}
                />
              ) : null}
            </Mapbox.ShapeSource>
          </>
        ) : null}

        {/* Single pins — Corner-style emoji/PNG pins. Grouped pins are drawn
            as MapPinGroup marker views below. */}
        <Mapbox.ShapeSource
          id="entities-source"
          shape={onGlobe ? NO_PINS : singles}
          onPress={handleEntityPress}
        >
          {/* Selected pin — accent ring under the pin */}
          <Mapbox.CircleLayer
            id="entity-selected-ring"
            filter={['==', ['get', 'fid'], selectedFeatureId ?? ''] as any}
            style={{
              circleRadius: ['+', PIN_RADIUS, 5] as any,
              circleColor: 'rgba(0,0,0,0)',
              circleStrokeWidth: 3,
              circleStrokeColor: accent,
            }}
          />

          {/* Pin background circles (emoji pins only) */}
          <Mapbox.CircleLayer
            id="entity-pin-bg"
            filter={NO_IMAGE as any}
            style={{
              circleRadius: PIN_RADIUS as any,
              circleColor: pinBg,
              circleStrokeWidth: 1.5,
              circleStrokeColor: pinStroke,
            }}
          />
          <Mapbox.SymbolLayer
            id="entity-pin-emoji"
            filter={NO_IMAGE as any}
            style={{
              iconImage: ['get', 'emoji'] as any,
              iconSize: EMOJI_ICON_SIZE as any,
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              ...overModel,
            }}
          />

          {/* Custom PNG pins (Mühle & friends) */}
          <Mapbox.SymbolLayer
            id="entity-pin-image"
            filter={HAS_IMAGE as any}
            style={{
              iconImage: ['get', 'markerImage'] as any,
              iconSize: ICON_SCALE as any,
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              ...overModel,
            }}
          />

          {/* Name labels — featured always, the rest from zoom 15.5. Labels
              collide (textOptional): the higher-ranked name stays. */}
          <Mapbox.SymbolLayer
            id="entity-label-featured"
            filter={['==', ['get', 'featured'], true] as any}
            style={{
              symbolSortKey: LABEL_SORT_KEY as any,
              textField: ['get', 'title'] as any,
              textSize: 12,
              textColor: labelColor,
              textHaloColor: labelHalo,
              textHaloWidth: 1.4,
              textFont: LABEL_FONT as any,
              textAnchor: 'left',
              textOffset: [1.6, 0] as any,
              textMaxWidth: 9,
              textOptional: true,
              ...overModel,
            }}
          />
          <Mapbox.SymbolLayer
            id="entity-label"
            filter={['!=', ['get', 'featured'], true] as any}
            minZoomLevel={15.5}
            style={{
              symbolSortKey: LABEL_SORT_KEY as any,
              textField: ['get', 'title'] as any,
              textSize: 11,
              textColor: labelColor,
              textHaloColor: labelHalo,
              textHaloWidth: 1.4,
              textFont: LABEL_FONT as any,
              textAnchor: 'left',
              textOffset: [1.6, 0] as any,
              textMaxWidth: 9,
              textOptional: true,
              ...overModel,
            }}
          />
        </Mapbox.ShapeSource>

        {/* Groups are drawn INTO the map (PointAnnotation rasterizes the
            view), so they move in the same frame as the pins while panning.
            MarkerView floated native views that the SDK repositions after
            each camera frame — on Android they trailed the map. */}
        {(onGlobe ? [] : groups).map((group) => (
          <PinGroupAnnotation key={group.key} group={group} onPress={handleGroupPress} isDark={isDark} />
        ))}

        {/* Live vehicles — simulated bus / ferry positions */}
        {vehicles && vehicles.features.length > 0 ? (
          <Mapbox.ShapeSource
            id="live-vehicles-source"
            shape={vehicles}
            onPress={handleVehiclePress}
          >
            <Mapbox.CircleLayer
              id="live-vehicles-bg"
              style={{
                circleRadius: 18,
                // The line colour is the ring: the vehicle art needs a plain ground.
                circleColor: pinBg,
                circleStrokeWidth: 3,
                circleStrokeColor: ['get', 'color'] as any,
                circleSortKey: 10,
              }}
            />
            <Mapbox.SymbolLayer
              id="live-vehicles-emoji"
              style={{
                iconImage: ['get', 'emoji'] as any,
                iconSize: 26 / EMOJI_IMAGE_POINTS,
                iconAllowOverlap: true,
                iconIgnorePlacement: true,
              }}
            />
            <Mapbox.SymbolLayer
              id="live-vehicles-label"
              style={{
                textField: ['get', 'line_code'] as any,
                textOffset: [0, 1.4] as any,
                textSize: 11,
                textColor: '#ffffff',
                textHaloColor: '#000000',
                textHaloWidth: 1.2,
                textAllowOverlap: true,
                textIgnorePlacement: true,
                textFont: LABEL_FONT as any,
              }}
            />
          </Mapbox.ShapeSource>
        ) : null}

        {/* Heading puck — animated blue arrow showing direction the user is facing */}
        <Mapbox.UserLocation
          visible={true}
          showsUserHeadingIndicator={true}
          androidRenderMode="compass"
        />
      </Mapbox.MapView>
    </View>
    </ProgressiveBlurEdges>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  sky: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
});

/** One photo-stack group as a map annotation; re-rasterized when its photos load or the theme flips. */
const PinGroupAnnotation = React.memo(function PinGroupAnnotation({
  group,
  onPress,
  isDark,
}: {
  group: PinGroup;
  onPress: (group: PinGroup) => void;
  isDark: boolean;
}) {
  const ref = useRef<any>(null);
  // Bumped after every tap: a selected annotation does not report a second
  // tap, so it is re-created deselected.
  const [generation, setGeneration] = useState(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    // Coalesce the up-to-three photo loads into one re-raster.
    refreshTimer.current = setTimeout(() => ref.current?.refresh?.(), 30);
  }, []);
  React.useEffect(() => {
    refresh();
  }, [isDark, refresh]);
  React.useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  return (
    <Mapbox.PointAnnotation
      ref={ref}
      key={`${group.key}:${generation}`}
      id={`group-${group.key}-${generation}`}
      coordinate={group.coordinate}
      // The front tile's centre sits on the anchor member's position.
      anchor={{ x: 0.5, y: 0.28 }}
      onSelected={() => {
        onPress(group);
        setGeneration((g) => g + 1);
      }}
    >
      <MapPinGroup group={group} onPress={onPress} onImageLoad={refresh} />
    </Mapbox.PointAnnotation>
  );
});
