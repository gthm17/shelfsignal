const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;

  const lat1Rad = toRadians(lat1);
  const lon1Rad = toRadians(lon1);
  const lat2Rad = toRadians(lat2);
  const lon2Rad = toRadians(lon2);

  const latDiff = lat2Rad - lat1Rad;
  const lonDiff = lon2Rad - lon1Rad;

  let a =
    Math.sin(latDiff / 2) ** 2 +
    Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(lonDiff / 2) ** 2;

  a = Math.min(1, Math.max(0, a));

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const EARTH_RADIUS_METRES = 6371000;

  return EARTH_RADIUS_METRES * c;
};

module.exports = calculateDistance;
