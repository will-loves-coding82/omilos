package server

import (
	"log"
	"net/http"
	"omilos-backend/internal/logger"
	"omilos-backend/internal/server/httpio"
	"strconv"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"go.uber.org/zap"
)

type PresignerHandler struct {
	PresignClient *s3.PresignClient
	BucketName    string
}

func NewPresignHandler(client *s3.PresignClient, bucket string) *PresignerHandler {
	return &PresignerHandler{
		PresignClient: client,
		BucketName:    bucket,
	}
}

type PresignedHandlerResponse struct {
	PresignedURL string `json:"presigned_url"`
}

// GetPresignedURL returns a URL for uploading one event cover image. The type and size query parameters are
// part of the signature, so S3 rejects an upload whose Content-Type or Content-Length doesn't match them.
func (h *PresignerHandler) GetPresignedURL(w http.ResponseWriter, r *http.Request) {
	log.Print("Getting presigned URL")
	contentType := r.URL.Query().Get("type")
	size, err := strconv.ParseInt(r.URL.Query().Get("size"), 10, 64)
	if err != nil {
		logger.AWS.Warn("invalid size query parameter", zap.String("path", r.URL.Path), zap.Error(err))
		httpio.BadRequest(w, r, ErrInvalidImageSize)
		return
	}

	key, err := newEventImageKey(contentType, size)
	if err != nil {
		logger.AWS.Warn("rejected event image upload", zap.String("type", contentType), zap.Int64("size", size), zap.Error(err))
		httpio.BadRequest(w, r, err)
		return
	}

	presignedReq, err := h.PresignClient.PresignPutObject(r.Context(), &s3.PutObjectInput{
		Bucket:        aws.String(h.BucketName),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
	})

	if err != nil {
		logger.AWS.Error("failed to generate presigned url", zap.String("path", r.URL.Path), zap.Error(err))
		httpio.InternalError(w, r, err)
		return
	}

	httpio.JSON(w, r, http.StatusOK, PresignedHandlerResponse{PresignedURL: presignedReq.URL})
}
