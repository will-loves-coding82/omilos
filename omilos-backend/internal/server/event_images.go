package server

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"omilos-backend/internal/logger"
	"regexp"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const (
	eventImagePrefix = "event-images/"

	// Keep in sync with the frontend's MAX_IMAGE_SIZE_BYTES and its server action body limit
	maxEventImageBytes = 10 * 1024 * 1024
)

// eventImageExtensions lists the accepted cover image types. SVG is left out on purpose because it can contain scripts.
var eventImageExtensions = map[string]string{
	"image/jpeg": "jpg",
	"image/png":  "png",
	"image/webp": "webp",
}

// Matches the part of a key after eventImagePrefix, as built by newEventImageKey
var eventImageName = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$`)

var (
	ErrUnsupportedImageType = errors.New("cover image must be a JPEG, PNG or WebP")
	ErrInvalidImageSize     = errors.New("cover image must be between 1 byte and 10MB")
	ErrInvalidImageURL      = errors.New("image_url must be an uploaded event image")
)

// newEventImageKey returns a unique object key for an upload, or an error if the type or size isn't allowed.
// The user's own filename is never used, so it can't end up in a public URL.
func newEventImageKey(contentType string, size int64) (string, error) {
	extension, ok := eventImageExtensions[contentType]
	if !ok {
		return "", ErrUnsupportedImageType
	}
	if size <= 0 || size > maxEventImageBytes {
		return "", ErrInvalidImageSize
	}

	return eventImagePrefix + uuid.NewString() + "." + extension, nil
}

// objectDeleter is the part of *s3.Client that EventImages uses, so tests can replace it
type objectDeleter interface {
	DeleteObject(ctx context.Context, params *s3.DeleteObjectInput, optFns ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
}

// EventImages checks that image URLs sent by clients point at our own uploads, and deletes images that are no longer used.
// The zero value rejects every new URL and never deletes anything.
type EventImages struct {
	baseURL string // e.g. https://my-bucket.s3.us-west-2.amazonaws.com/event-images/
	bucket  string
	s3      objectDeleter
}

// NewEventImages asks the AWS SDK for the bucket's address, so it always matches the presigned URLs.
func NewEventImages(ctx context.Context, client objectDeleter, region string, bucket string) (EventImages, error) {
	if region == "" || bucket == "" {
		return EventImages{}, errors.New("AWS region and OMILOS_S3_BUCKET must both be set")
	}

	params := s3.EndpointParameters{Region: aws.String(region), Bucket: aws.String(bucket)}.WithDefaults()
	endpoint, err := s3.NewDefaultEndpointResolverV2().ResolveEndpoint(ctx, params)
	if err != nil {
		return EventImages{}, fmt.Errorf("resolving bucket endpoint: %w", err)
	}

	return EventImages{
		baseURL: strings.TrimSuffix(endpoint.URI.String(), "/") + "/" + eventImagePrefix,
		bucket:  bucket,
		s3:      client,
	}, nil
}

// objectKey returns the S3 key of an image in our event-images folder. Unlike isUpload, it also accepts
// the names of images uploaded before these checks existed, which were saved URL-encoded.
func (e EventImages) objectKey(imageURL string) (string, bool) {
	if e.baseURL == "" {
		return "", false
	}
	name, ok := strings.CutPrefix(imageURL, e.baseURL)
	if !ok || name == "" {
		return "", false
	}
	name, err := url.PathUnescape(name)
	if err != nil || strings.Contains(name, "/") {
		return "", false
	}
	return eventImagePrefix + name, true
}

// Delete removes an image that no event uses anymore. URLs outside our event-images folder are skipped.
// Failures are only logged, because the database change they follow has already succeeded.
func (e EventImages) Delete(ctx context.Context, imageURL string) {
	key, ok := e.objectKey(imageURL)
	if !ok || e.s3 == nil {
		logger.AWS.Warn("skipped deleting an image outside the event images folder", zap.String("imageUrl", imageURL))
		return
	}

	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	_, err := e.s3.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(e.bucket), Key: aws.String(key)})
	if err != nil {
		logger.AWS.Error("failed to delete unused event image", zap.String("key", key), zap.Error(err))
		return
	}
	logger.AWS.Info("deleted unused event image", zap.String("key", key))
}

func (e EventImages) isUpload(imageURL string) bool {
	if e.baseURL == "" {
		return false
	}
	name, ok := strings.CutPrefix(imageURL, e.baseURL)
	return ok && eventImageName.MatchString(name)
}

// ValidateNew checks the image URL of a new event. Cover images are optional, so it can be empty.
func (e EventImages) ValidateNew(imageURL string) error {
	if imageURL == "" || e.isUpload(imageURL) {
		return nil
	}
	return ErrInvalidImageURL
}

// ValidateUpdate is ValidateNew for an existing event, but also accepts the URL the event already has.
// Images saved before these checks existed have other names, and their events must stay editable.
func (e EventImages) ValidateUpdate(imageURL string, getCurrentURL func() (string, error)) error {
	if e.ValidateNew(imageURL) == nil {
		return nil
	}

	currentURL, err := getCurrentURL()
	if err != nil {
		return fmt.Errorf("getting current image url: %w", err)
	}
	if imageURL != currentURL {
		return ErrInvalidImageURL
	}
	return nil
}
