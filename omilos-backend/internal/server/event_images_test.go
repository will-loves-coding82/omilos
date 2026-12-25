package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"omilos-backend/internal/app"
	"omilos-backend/internal/logger"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

const (
	testImagesURL = "https://test-bucket.s3.us-west-2.amazonaws.com/event-images/"
	testImageURL  = testImagesURL + "0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b.jpg"
)

func TestMain(m *testing.M) {
	logger.InitLoggers() // handlers log through package-level loggers
	m.Run()
}

func testPresignHandler() *PresignerHandler {
	client := s3.New(s3.Options{
		Region: "us-west-2",
		Credentials: aws.CredentialsProviderFunc(func(context.Context) (aws.Credentials, error) {
			return aws.Credentials{AccessKeyID: "test", SecretAccessKey: "test"}, nil
		}),
	})
	return NewPresignHandler(s3.NewPresignClient(client), "test-bucket")
}

func testEventImages(t *testing.T) EventImages {
	t.Helper()
	images, err := NewEventImages(context.Background(), &fakeS3{}, "us-west-2", "test-bucket")
	if err != nil {
		t.Fatalf("NewEventImages: %v", err)
	}
	return images
}

func presign(contentType string, size string) *httptest.ResponseRecorder {
	query := url.Values{"type": {contentType}, "size": {size}}
	w := httptest.NewRecorder()
	testPresignHandler().GetPresignedURL(w, httptest.NewRequest(http.MethodGet, "/presign?"+query.Encode(), nil))
	return w
}

func TestGetPresignedURLSignsTypeAndSize(t *testing.T) {
	images := testEventImages(t)

	for contentType, extension := range map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"} {
		t.Run(contentType, func(t *testing.T) {
			w := presign(contentType, "2048")
			if w.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d: %s", w.Code, w.Body)
			}

			var body struct {
				Data PresignedHandlerResponse `json:"data"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}

			imageURL, query, _ := strings.Cut(body.Data.PresignedURL, "?")
			if !strings.HasSuffix(imageURL, extension) {
				t.Errorf("expected a %s file, got %s", extension, imageURL)
			}
			// The frontend saves this URL on the event, so it has to pass our own check
			if err := images.ValidateNew(imageURL); err != nil {
				t.Errorf("presigned url %s was rejected: %v", imageURL, err)
			}

			values, err := url.ParseQuery(query)
			if err != nil {
				t.Fatal(err)
			}
			signed := strings.Split(values.Get("X-Amz-SignedHeaders"), ";")
			for _, header := range []string{"content-length", "content-type"} {
				if !slices.Contains(signed, header) {
					t.Errorf("%s is not signed, got %v", header, signed)
				}
			}
		})
	}
}

func TestGetPresignedURLRejectsInvalidUploads(t *testing.T) {
	tooLarge := strconv.Itoa(maxEventImageBytes + 1)

	tests := map[string]struct{ contentType, size string }{
		"html":         {"text/html", "10"},
		"svg":          {"image/svg+xml", "10"},
		"gif":          {"image/gif", "10"},
		"type suffix":  {"image/png; charset=utf-8", "10"},
		"missing type": {"", "10"},
		"too large":    {"image/png", tooLarge},
		"empty file":   {"image/png", "0"},
		"negative":     {"image/png", "-1"},
		"missing size": {"image/png", ""},
		"not a number": {"image/png", "10MB"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			if w := presign(tt.contentType, tt.size); w.Code != http.StatusBadRequest {
				t.Errorf("expected 400, got %d: %s", w.Code, w.Body)
			}
		})
	}

	if w := presign("image/png", strconv.Itoa(maxEventImageBytes)); w.Code != http.StatusOK {
		t.Errorf("expected exactly 10MB to be allowed, got %d: %s", w.Code, w.Body)
	}
}

var invalidImageURLs = map[string]string{
	"another site":        "https://evil.test/event-images/0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b.jpg",
	"another bucket":      strings.Replace(testImageURL, "test-bucket", "other-bucket", 1),
	"lookalike host":      strings.Replace(testImageURL, ".com/", ".com.evil.test/", 1),
	"host as credentials": strings.Replace(testImageURL, ".com/", ".com@evil.test/", 1),
	"http":                strings.Replace(testImageURL, "https", "http", 1),
	"another folder":      strings.Replace(testImageURL, "event-images", "private", 1),
	"path traversal":      testImagesURL + "../private/0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b.jpg",
	"folder only":         testImagesURL,
	"another extension":   strings.Replace(testImageURL, ".jpg", ".html", 1),
	"query string":        testImageURL + "?v=2",
	"trailing newline":    testImageURL + "\n",
	"javascript":          "javascript:alert(1)",
}

func TestEventImagesValidateNew(t *testing.T) {
	images := testEventImages(t)

	for _, valid := range []string{"", testImageURL} {
		if err := images.ValidateNew(valid); err != nil {
			t.Errorf("expected %q to be valid, got %v", valid, err)
		}
	}
	for name, imageURL := range invalidImageURLs {
		if err := images.ValidateNew(imageURL); !errors.Is(err, ErrInvalidImageURL) {
			t.Errorf("%s: expected %q to be rejected, got %v", name, imageURL, err)
		}
	}
	if err := (EventImages{}).ValidateNew(testImageURL); !errors.Is(err, ErrInvalidImageURL) {
		t.Errorf("expected the zero value to reject images, got %v", err)
	}
}

func TestEventImagesValidateUpdate(t *testing.T) {
	images := testEventImages(t)
	legacyURL := testImagesURL + "0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b-my photo.HEIC"
	current := func() (string, error) { return legacyURL, nil }

	for _, valid := range []string{"", testImageURL, legacyURL} {
		if err := images.ValidateUpdate(valid, current); err != nil {
			t.Errorf("expected %q to be valid, got %v", valid, err)
		}
	}
	for name, imageURL := range invalidImageURLs {
		if err := images.ValidateUpdate(imageURL, current); !errors.Is(err, ErrInvalidImageURL) {
			t.Errorf("%s: expected %q to be rejected, got %v", name, imageURL, err)
		}
	}

	dbErr := errors.New("db down")
	err := images.ValidateUpdate(legacyURL, func() (string, error) { return "", dbErr })
	if !errors.Is(err, dbErr) || errors.Is(err, ErrInvalidImageURL) {
		t.Errorf("expected the lookup error, got %v", err)
	}
}

type fakeS3 struct {
	deleted []string
	err     error
}

func (f *fakeS3) DeleteObject(_ context.Context, params *s3.DeleteObjectInput, _ ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	if aws.ToString(params.Bucket) != "test-bucket" {
		return nil, errors.New("wrong bucket")
	}
	f.deleted = append(f.deleted, aws.ToString(params.Key))
	return &s3.DeleteObjectOutput{}, f.err
}

func TestEventImagesDelete(t *testing.T) {
	fake := &fakeS3{}
	images := testEventImages(t)
	images.s3 = fake

	images.Delete(context.Background(), testImageURL)
	// Images saved before the naming change kept the user's filename, URL-encoded
	images.Delete(context.Background(), testImagesURL+"0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b-my%20photo.HEIC")
	for _, outside := range []string{
		"", "https://evil.test/event-images/x.jpg", testImagesURL, testImagesURL + "a%2Fb.jpg", testImagesURL + "bad%zz.jpg",
		strings.Replace(testImageURL, "event-images", "private", 1),
	} {
		images.Delete(context.Background(), outside)
	}

	want := []string{"event-images/0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b.jpg", "event-images/0b9f6a52-3c1d-4e8f-9a7b-2d4c6e8f0a1b-my photo.HEIC"}
	if !slices.Equal(fake.deleted, want) {
		t.Errorf("expected only our two images to be deleted, got %q", fake.deleted)
	}

	// A failed delete must not panic or return anything to the caller
	images.s3 = &fakeS3{err: errors.New("access denied")}
	images.Delete(context.Background(), testImageURL)

	// Nor can the zero value delete anything
	(EventImages{}).Delete(context.Background(), testImageURL)
}

func TestCreateNewEventRejectsForeignImageURL(t *testing.T) {
	// A nil client would panic if the handler got as far as the database
	handler := NewEventHandler(nil, testEventImages(t))
	body, _ := json.Marshal(map[string]string{"title": "Party", "image_url": invalidImageURLs["another site"]})

	r := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader(body))
	r = r.WithContext(context.WithValue(r.Context(), userContextKey, app.User{Id: 1}))
	w := httptest.NewRecorder()
	handler.CreateNewEvent(w, r)

	if w.Code != http.StatusBadRequest {
		t.Errorf("expected 400, got %d: %s", w.Code, w.Body)
	}
}
