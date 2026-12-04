<?php
/**
 * Serve a saved original photo through PHP when the host blocks direct access
 * to files under /trip. Only validated original-image paths are exposed.
 */

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    exit('Method not allowed.');
}

$folderSlug = (string) ($_GET['folder'] ?? '');
$tripSlug = (string) ($_GET['trip'] ?? '');
$filename = basename((string) ($_GET['filename'] ?? ''));

if (!preg_match('/^[a-z0-9_-]{1,64}$/', $folderSlug)
    || !preg_match('/^[a-z0-9_-]{1,60}$/', $tripSlug)
    || !preg_match('/^original_[1-9][0-9]*(?:_[a-f0-9]{64})?\.(?:jpe?g|png|webp)$/i', $filename)) {
    http_response_code(404);
    exit('Original image not found.');
}

$tripRoot = realpath(__DIR__ . '/trip');
$tripDirectory = $tripRoot === false
    ? false
    : realpath($tripRoot . DIRECTORY_SEPARATOR . $folderSlug . DIRECTORY_SEPARATOR . $tripSlug);

if ($tripRoot === false || $tripDirectory === false
    || strpos($tripDirectory, $tripRoot . DIRECTORY_SEPARATOR) !== 0) {
    http_response_code(404);
    exit('Original image not found.');
}

$imagePath = realpath($tripDirectory . DIRECTORY_SEPARATOR . $filename);
if ($imagePath === false
    || strpos($imagePath, $tripDirectory . DIRECTORY_SEPARATOR) !== 0
    || !is_file($imagePath)) {
    http_response_code(404);
    exit('Original image not found.');
}

$imageInfo = @getimagesize($imagePath);
$allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
if ($imageInfo === false || !in_array($imageInfo['mime'] ?? '', $allowedTypes, true)) {
    http_response_code(404);
    exit('Original image not found.');
}

header('Content-Type: ' . $imageInfo['mime']);
header('Content-Length: ' . (string) filesize($imagePath));
header('Cache-Control: public, max-age=3600');
header('X-Content-Type-Options: nosniff');
readfile($imagePath);
