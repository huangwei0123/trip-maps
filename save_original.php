<?php
/**
 * Upload original photos individually for Pro accounts. Keeping each request
 * to one image avoids PHP's aggregate post_max_size limit on large trips.
 */

require_once __DIR__ . '/lib/bootstrap.php';
require_once __DIR__ . '/lib/auth.php';
require_once __DIR__ . '/lib/billing.php';
require_once __DIR__ . '/lib/usage.php';

// API responses must remain valid JSON; keep PHP diagnostics in server logs.
ini_set('display_errors', '0');
ini_set('log_errors', '1');

boot_session();

$method = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
$action = (string) ($_GET['action'] ?? $_POST['action'] ?? 'upload');
$isCheck = $method === 'GET' && $action === 'check';
$isDiagnostics = $method === 'GET' && $action === 'diagnostics';
$isReadAction = $isCheck || $isDiagnostics;
if (!$isReadAction && $method !== 'POST') {
    json_fail('Method not allowed.', 405);
}

$user = require_verified();
if (!$isReadAction) {
    require_csrf();
}

$folderSlug = (string) $user['folder_slug'];
if (!preg_match('/^[a-z0-9_-]{1,64}$/', $folderSlug)) {
    json_fail('Invalid user directory identifier.', 400);
}

$entitlement = billing_entitlement($user);
if (!$entitlement['is_pro']) {
    json_fail(
        'Original-resolution server hosting requires a Pro plan.',
        403,
        ['error_code' => 'PRO_REQUIRED']
    );
}

if ($isDiagnostics) {
    json_out([
        'success' => true,
        'php_version' => PHP_VERSION,
        'upload_max_filesize' => (string) ini_get('upload_max_filesize'),
        'post_max_size' => (string) ini_get('post_max_size'),
        'max_execution_time' => (string) ini_get('max_execution_time'),
        'max_input_time' => (string) ini_get('max_input_time'),
        'memory_limit' => (string) ini_get('memory_limit'),
    ]);
}

$request = $isCheck ? $_GET : $_POST;
$tripSlug = preg_replace('/[^a-z0-9_-]/', '-', strtolower(trim((string) ($request['trip_slug'] ?? ''))));
$tripSlug = trim((string) $tripSlug, '-');
$tripSlug = substr($tripSlug !== '' ? $tripSlug : 'trip-' . time(), 0, 60);
$tripDir = __DIR__ . '/trip/' . $folderSlug . '/' . $tripSlug;

function originalFilesFromPost(): array
{
    $files = json_decode((string) ($_POST['original_files'] ?? ''), true);
    if (!is_array($files) || !$files || count($files) > 1000) {
        json_fail('Original image list is missing or invalid.');
    }

    $validated = [];
    $indices = [];
    foreach ($files as $file) {
        if (!is_array($file)
            || !isset($file['index'], $file['filename'])
            || !is_int($file['index'])
            || !is_string($file['filename'])) {
            json_fail('Original image list is invalid.');
        }
        $index = $file['index'];
        $filename = basename($file['filename']);
        if ($index < 1 || $index > 1000
            || isset($indices[$index])
            || !preg_match('/^original_' . $index . '(?:_[a-f0-9]{64})?\.(jpe?g|png|webp)$/i', $filename)) {
            json_fail('Original image list is invalid.');
        }
        $indices[$index] = true;
        $validated[] = ['index' => $index, 'filename' => $filename];
    }

    return $validated;
}

function originalImagePath(string $tripDir, string $filename): string
{
    $path = $tripDir . '/' . $filename;
    if (!is_file($path) || @getimagesize($path) === false) {
        json_fail('An original image is missing. Please retry saving this trip.');
    }
    return $path;
}

function validOriginalFilename(string $filename): bool
{
    return (bool) preg_match(
        '/^original_[1-9][0-9]*(?:_[a-f0-9]{64})?\.(jpe?g|png|webp)$/i',
        $filename
    );
}

function phpIniBytes(string $value): int
{
    $value = trim($value);
    if ($value === '' || $value === '0' || $value === '-1') {
        return 0;
    }

    $unit = strtolower(substr($value, -1));
    $number = (float) $value;
    if ($unit === 'g') {
        $number *= 1024 * 1024 * 1024;
    } elseif ($unit === 'm') {
        $number *= 1024 * 1024;
    } elseif ($unit === 'k') {
        $number *= 1024;
    }
    return (int) $number;
}

if ($isCheck) {
    $filename = basename((string) ($_GET['filename'] ?? ''));
    $sha256 = strtolower((string) ($_GET['sha256'] ?? ''));
    if (!validOriginalFilename($filename) || !preg_match('/^[a-f0-9]{64}$/', $sha256)) {
        json_fail('Invalid original image check.', 400);
    }

    $path = $tripDir . '/' . $filename;
    $storedHash = is_file($path) ? @hash_file('sha256', $path) : false;
    $exists = is_string($storedHash) && hash_equals($sha256, $storedHash);
    json_out(['success' => true, 'exists' => $exists, 'filename' => $exists ? $filename : null]);
}

if ($action === 'upload') {
    $file = $_FILES['original_file'] ?? null;
    if (!is_array($file)) {
        $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        $postMax = (string) ini_get('post_max_size');
        $postMaxBytes = phpIniBytes($postMax);
        if ($contentLength > 0 && $postMaxBytes > 0 && $contentLength > $postMaxBytes) {
            json_fail(
                'This request exceeded the active PHP post_max_size (' . $postMax . ').',
                413,
                [
                    'error_code' => 'PHP_POST_MAX_SIZE',
                    'content_length_bytes' => $contentLength,
                    'post_max_size' => $postMax,
                ]
            );
        }
        json_fail('PHP did not receive the original image file.', 400, ['error_code' => 'UPLOAD_NO_FILE']);
    }

    $uploadError = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($uploadError !== UPLOAD_ERR_OK) {
        $uploadErrors = [
            UPLOAD_ERR_INI_SIZE => [
                'The image exceeds the active PHP upload_max_filesize.',
                'PHP_UPLOAD_MAX_FILESIZE',
                413,
            ],
            UPLOAD_ERR_FORM_SIZE => [
                'The image exceeds the upload form size limit.',
                'PHP_FORM_MAX_FILESIZE',
                413,
            ],
            UPLOAD_ERR_PARTIAL => [
                'The image upload was interrupted before the whole file arrived.',
                'PHP_UPLOAD_PARTIAL',
                400,
            ],
            UPLOAD_ERR_NO_FILE => [
                'PHP received no original image file.',
                'UPLOAD_NO_FILE',
                400,
            ],
            UPLOAD_ERR_NO_TMP_DIR => [
                'PHP could not find its temporary upload directory.',
                'PHP_UPLOAD_NO_TMP_DIR',
                500,
            ],
            UPLOAD_ERR_CANT_WRITE => [
                'PHP could not write the uploaded image to its temporary directory.',
                'PHP_UPLOAD_CANT_WRITE',
                500,
            ],
            UPLOAD_ERR_EXTENSION => [
                'A PHP extension stopped the image upload.',
                'PHP_UPLOAD_EXTENSION',
                500,
            ],
        ];
        [$message, $errorCode, $status] = $uploadErrors[$uploadError] ?? [
            'PHP rejected the original image upload.',
            'PHP_UPLOAD_UNKNOWN',
            500,
        ];
        json_fail($message, $status, [
            'error_code' => $errorCode,
            'php_upload_error' => $uploadError,
            'upload_max_filesize' => (string) ini_get('upload_max_filesize'),
            'post_max_size' => (string) ini_get('post_max_size'),
        ]);
    }

    $size = (int) ($file['size'] ?? 0);
    if ($size <= 0 || $size > $entitlement['image_max_bytes']) {
        json_fail(
            'Each original image is limited to ' . human_bytes($entitlement['image_max_bytes'])
            . ' on your current plan.',
            413,
            ['error_code' => 'FILE_TOO_LARGE']
        );
    }

    $tmp = (string) ($file['tmp_name'] ?? '');
    if (!is_uploaded_file($tmp) || @getimagesize($tmp) === false) {
        json_fail('The original image is not a valid, supported image file.');
    }

    $filename = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename((string) ($_POST['filename'] ?? '')));
    if (!validOriginalFilename($filename)) {
        json_fail('Invalid original image filename.');
    }
    $expectedHash = strtolower((string) ($_POST['sha256'] ?? ''));
    if (!preg_match('/^[a-f0-9]{64}$/', $expectedHash)) {
        json_fail('Invalid original image checksum.');
    }
    $uploadedHash = @hash_file('sha256', $tmp);
    if (!is_string($uploadedHash) || !hash_equals($expectedHash, $uploadedHash)) {
        json_fail('Original image verification failed.', 400);
    }

    try {
        $lock = lock_user_storage($folderSlug);
    } catch (Throwable $e) {
        audit('Could not lock storage for user ' . (int) $user['id'] . ': ' . $e->getMessage());
        json_fail('Could not prepare your storage. Please try again.', 500);
    }

    if (!is_dir($tripDir) && !@mkdir($tripDir, 0755, true) && !is_dir($tripDir)) {
        unlock_user_storage($lock);
        json_fail('Failed to create trip directory.', 500);
    }
    if (!is_file($tripDir . '/index.html')) {
        @file_put_contents($tripDir . '/index.html', '<!doctype html><title>Trip Assets</title>');
    }

    $destination = $tripDir . '/' . $filename;
    $usedBytes = user_storage_bytes($folderSlug);

    // Older versions used index-based names. Reuse an identical legacy file
    // without requiring a separate client preflight request.
    if (preg_match('/^original_([1-9][0-9]*)_[a-f0-9]{64}\.(jpe?g|png|webp)$/i', $filename, $parts)) {
        $legacyFilename = 'original_' . $parts[1] . '.' . $parts[2];
        $legacyPath = $tripDir . '/' . $legacyFilename;
        if (is_file($legacyPath)) {
            $legacyHash = @hash_file('sha256', $legacyPath);
            if (is_string($legacyHash) && hash_equals($expectedHash, $legacyHash)) {
                unlock_user_storage($lock);
                json_out([
                    'success' => true,
                    'already_exists' => true,
                    'filename' => $legacyFilename,
                    'saved_path' => "trip/$folderSlug/$tripSlug/$legacyFilename",
                    'storage_used_bytes' => $usedBytes,
                    'storage_quota_bytes' => $entitlement['storage_quota_bytes'],
                ]);
            }
        }
    }

    if (is_file($destination)) {
        $existingHash = @hash_file('sha256', $destination);
        unlock_user_storage($lock);
        if (is_string($existingHash) && hash_equals($expectedHash, $existingHash)) {
            json_out([
                'success' => true,
                'already_exists' => true,
                'filename' => $filename,
                'saved_path' => "trip/$folderSlug/$tripSlug/$filename",
                'storage_used_bytes' => $usedBytes,
                'storage_quota_bytes' => $entitlement['storage_quota_bytes'],
            ]);
        }
        json_fail(
            'A different original image already uses this filename; no files were overwritten.',
            409,
            ['error_code' => 'ORIGINAL_EXISTS']
        );
    }

    $projectedBytes = $usedBytes + $size;
    if ($projectedBytes > $entitlement['storage_quota_bytes']) {
        unlock_user_storage($lock);
        json_fail(
            'This upload would exceed your ' . human_bytes($entitlement['storage_quota_bytes'])
            . ' storage limit. Upgrade your plan or delete saved trips to make room.',
            409,
            [
                'error_code' => 'QUOTA_EXCEEDED',
                'storage_used_bytes' => $usedBytes,
                'storage_quota_bytes' => $entitlement['storage_quota_bytes'],
            ]
        );
    }

    if (!move_uploaded_file($tmp, $destination)) {
        unlock_user_storage($lock);
        json_fail('Failed to save the original image. Please try again.', 500);
    }

    $usedBytes = $projectedBytes;
    unlock_user_storage($lock);
    json_out([
        'success' => true,
        'already_exists' => false,
        'filename' => $filename,
        'saved_path' => "trip/$folderSlug/$tripSlug/$filename",
        'storage_used_bytes' => $usedBytes,
        'storage_quota_bytes' => $entitlement['storage_quota_bytes'],
    ]);
}

if ($action === 'complete') {
    $files = originalFilesFromPost();
    $savedOriginals = [];
    $bytes = 0;
    foreach ($files as $file) {
        $path = originalImagePath($tripDir, $file['filename']);
        $savedOriginals[] = 'trip/' . $folderSlug . '/' . $tripSlug . '/' . basename($path);
        $bytes += (int) @filesize($path);
    }

    usage_log('link_created', $folderSlug, [
        'trip' => $tripSlug,
        'mode' => 'images_only',
        'quality' => 'original',
        'path' => "trip/$folderSlug/$tripSlug/",
        'bytes' => $bytes,
        'photos' => count($savedOriginals),
        'original_photos' => count($savedOriginals),
    ]);

    json_out([
        'success' => true,
        'email' => $user['email'],
        'folder_slug' => $folderSlug,
        'saved_photos' => $savedOriginals,
        'storage_used_bytes' => user_storage_bytes($folderSlug),
        'storage_quota_bytes' => $entitlement['storage_quota_bytes'],
    ]);
}

json_fail('Invalid action.', 400);
