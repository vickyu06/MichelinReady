FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY MichelinReady.Web/MichelinReady.Web.csproj MichelinReady.Web/
RUN dotnet restore MichelinReady.Web/MichelinReady.Web.csproj
COPY MichelinReady.Web/ MichelinReady.Web/
RUN dotnet publish MichelinReady.Web/MichelinReady.Web.csproj -c Release --no-restore -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=build /app/publish .
USER $APP_UID
ENTRYPOINT ["dotnet", "MichelinReady.Web.dll"]
